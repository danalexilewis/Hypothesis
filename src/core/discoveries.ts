import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { clinicalFindings } from './gate'
import { readJson, sha256, writeJson } from './paths'
import { normalizeDoi, canonicalMagnet, decodeForGate, ingestionDir, readLatestRun, safeFeedUrl, sanitizeTorrentFinding, type StagedItem, type SearchReport } from './watch'

export type Discovery = StagedItem & { key: string; search: string; kind: 'pubmed' | 'europepmc' | 'feed' | 'agent' | 'link'; foundAt: string }
type Decision = { rejected?: boolean; deferredAt?: number; title?: string; url?: string }
type State = { decisions: Record<string, Decision> }
const statePath = (root: string) => path.join(ingestionDir(root), 'review.json')

// Cache only screened, explicitly selected fields. A global LRU bounds both run count
// and retained text, including when several libraries are opened in one process.
const MAX_CACHED_RUNS = 2048
const MAX_CACHE_BYTES = 32 * 1024 * 1024
type Fingerprint = { file: string; signature: string }
type CachedRun = { files: Fingerprint[]; items: Discovery[]; bytes: number }
const cache = new Map<string, CachedRun>()
let cacheBytes = 0

async function signature(file: string): Promise<string | null> {
  try {
    const info = await stat(file, { bigint: true })
    return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
function forget(key: string) {
  const previous = cache.get(key)
  if (previous) cacheBytes -= previous.bytes
  cache.delete(key)
}
function remember(key: string, entry: CachedRun) {
  forget(key)
  if (entry.bytes > MAX_CACHE_BYTES) return
  while (cache.size >= MAX_CACHED_RUNS || cacheBytes + entry.bytes > MAX_CACHE_BYTES) {
    const oldest = cache.keys().next().value as string | undefined
    if (!oldest) break
    forget(oldest)
  }
  cache.set(key, entry)
  cacheBytes += entry.bytes
}

async function readRun(folder: string): Promise<Discovery[]> {
  const runFile = path.join(folder, 'run.json')
  const cached = cache.get(folder)
  if (cached) {
    const current = await Promise.all(cached.files.map(async ({ file, signature: expected }) => (await signature(file)) === expected))
    if (current.every(Boolean)) {
      // Move to the back for bounded least-recently-used eviction.
      cache.delete(folder); cache.set(folder, cached)
      return cached.items
    }
    forget(folder)
  }
  const files: Fingerprint[] = []
  let complete = true
  async function readStable(file: string): Promise<string | null> {
    const before = await signature(file)
    if (!before) { complete = false; return null }
    try {
      const text = await readFile(file, 'utf8')
      const after = await signature(file)
      if (before !== after) complete = false
      if (after) files.push({ file, signature: after })
      return text
    } catch { complete = false; return null }
  }
  let run: { startedAt: string; searches: (Omit<SearchReport, 'kind'> & { kind: Discovery['kind'] })[] }
  try {
    const text = await readStable(runFile)
    if (!text) return []
    run = JSON.parse(text)
  } catch { return [] }
  if (typeof run.startedAt !== 'string' || clinicalFindings(run.startedAt).length || !Array.isArray(run.searches)) return []
  const items: Discovery[] = []
  for (const search of run.searches) {
    if (!search || !search.ok || !['feed', 'pubmed', 'europepmc', 'agent', 'link'].includes(search.kind) || typeof search.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(search.id)) continue
    let staged: { items?: StagedItem[] }
    try {
      const text = await readStable(path.join(folder, search.id, 'items.json'))
      if (!text) continue
      staged = JSON.parse(text)
    } catch { complete = false; continue }
    if (staged.items !== undefined && !Array.isArray(staged.items)) { complete = false; continue }
    for (const original of staged.items ?? []) {
      const item = typeof original?.url === 'string' && /^magnet:/i.test(original.url) ? sanitizeTorrentFinding(original) : original
      if (!item || (item.id !== undefined && typeof item.id !== 'string') || typeof item.title !== 'string' || typeof item.url !== 'string' || typeof item.summary !== 'string') continue
      if (item.publishedAt != null && typeof item.publishedAt !== 'string') continue
      if (item.abstract != null && typeof item.abstract !== 'string') continue
      if (item.source != null && typeof item.source !== 'string') continue
      if (clinicalFindings([item.id, decodeForGate(item.title), decodeForGate(item.url), item.summary, item.publishedAt ?? '', item.abstract ?? '', item.source ?? ''].join('\n')).length) continue
      try { if (!['https:', 'http:', 'magnet:'].includes(new URL(item.url).protocol)) continue } catch { continue }
      if (!item.url.startsWith('magnet:') && !safeFeedUrl(item.url)) continue
      const key = sha256(item.url || `${search.kind}:${item.id}`)
      // Never retain arbitrary unvalidated fields from staged JSON in the cache.
      const doi = search.kind === 'link' ? normalizeDoi(item.doi) : undefined
      const pmid = search.kind === 'link' && typeof item.pmid === 'string' && /^[1-9]\d{0,8}$/.test(item.pmid) ? item.pmid : undefined
      if (doi && clinicalFindings(doi).length) continue
      items.push({ ...(doi && { doi }), ...(pmid && { pmid }), id: item.id ?? '', title: item.title, url: item.url, summary: item.summary, publishedAt: item.publishedAt ?? null, abstract: item.abstract, source: item.source, key, search: search.id, kind: search.kind, foundAt: run.startedAt })
    }
  }
  if (complete) {
    const bytes = files.reduce((sum, file) => sum + (file.file.length + file.signature.length + 128) * 2, 0) + items.reduce((sum, item) => sum + (item.id.length + item.title.length + item.url.length + item.summary.length + (item.publishedAt?.length ?? 0) + (item.abstract?.length ?? 0) + (item.source?.length ?? 0) + item.foundAt.length + 256) * 2, 0)
    remember(folder, { files, items, bytes })
  }
  return items
}

export async function readDiscoveries(root: string): Promise<{ items: Discovery[]; latest: Awaited<ReturnType<typeof readLatestRun>> }> {
  const state = await readJson<State>(statePath(root), { decisions: {} })
  let dirs: string[] = []
  const base = path.resolve(ingestionDir(root))
  try { dirs = await readdir(base) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const folders = dirs.filter((value) => /^\d{4}-\d\d-\d\dT\d{6}Z(?:-\d+)?$/.test(value)).sort().reverse().map((dir) => path.join(base, dir))
  const present = new Set(folders)
  for (const key of cache.keys()) if (path.dirname(key) === base && !present.has(key)) forget(key)
  // Limit concurrent filesystem operations while preserving run order.
  const runs: Discovery[][] = []
  for (let index = 0; index < folders.length; index += 32) runs.push(...await Promise.all(folders.slice(index, index + 32).map(readRun)))
  const found = new Map<string, Discovery>()
  for (const items of runs) for (const item of items) {
    if (found.has(item.key) || state.decisions[item.key]?.rejected) continue
    const decision = state.decisions[item.key]
    found.set(item.key, { ...item, ...(decision?.url && decision.url !== item.url ? { doi: undefined, pmid: undefined } : {}), title: decision?.title ?? item.title, url: decision?.url ?? item.url })
  }
  const items = [...found.values()].sort((a, b) => {
    const aDeferred = state.decisions[a.key]?.deferredAt ?? 0
    const bDeferred = state.decisions[b.key]?.deferredAt ?? 0
    if (aDeferred !== bDeferred) return aDeferred === 0 ? -1 : bDeferred === 0 ? 1 : aDeferred - bDeferred
    return b.foundAt.localeCompare(a.foundAt)
  })
  return { items, latest: await readLatestRun(root) }
}

export async function changeDiscovery(root: string, raw: unknown) {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid review action.')
  const { key, action, title, url } = raw as Record<string, unknown>
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid finding.')
  if (!['reject', 'accept', 'defer', 'undo', 'edit'].includes(String(action))) throw new Error('Invalid review action.')
  const state = await readJson<State>(statePath(root), { decisions: {} })
  const previous = state.decisions[key] ?? {}
  if (action === 'undo') { const { title, url } = previous; state.decisions[key] = { title, url } }
  if (action === 'reject' || action === 'accept') state.decisions[key] = { ...previous, rejected: true }
  if (action === 'defer') state.decisions[key] = { ...previous, deferredAt: Date.now() }
  if (action === 'edit') {
    if (typeof title !== 'string' || !title.trim() || title.length > 1000 || typeof url !== 'string' || url.length > 2048) throw new Error('Invalid metadata.')
    if (clinicalFindings(`${decodeForGate(title)}\n${decodeForGate(url)}`).length) throw new Error('Metadata could not be saved.')
    const parsed = new URL(url)
    const safeUrl = parsed.protocol === 'magnet:' ? canonicalMagnet(url) : ['https:', 'http:'].includes(parsed.protocol) && safeFeedUrl(url) ? url : null
    if (!safeUrl) throw new Error('Invalid URL.')
    const safe = parsed.protocol === 'magnet:' ? sanitizeTorrentFinding({ id: '', title: title.trim(), url: safeUrl, publishedAt: null, summary: '' }) : null
    state.decisions[key] = { ...previous, title: safe?.title ?? title.trim(), url: safeUrl }
  }
  await writeJson(statePath(root), state)
}
