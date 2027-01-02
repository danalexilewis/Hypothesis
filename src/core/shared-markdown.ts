import { constants } from 'node:fs'
import { mkdir, open, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import { stringify } from 'yaml'
import { extractedLinks, parseFrontmatter, type ApprovedCitation } from './frontmatter'
import { validateCitation } from './import'
import { reindex } from './library'
import { withLibraryMutation } from './library-mutation'
import { readNote, saveNote } from './notes'
import { legacyMarkdownPath, notesDir, referencesDir, sha256, studyMarkdownPath } from './paths'
import { hasSensitiveContent } from './share-safety'
import { isUnpagedSource, SHARED_SOURCE_LEAD, unpagedSourceText } from './source-text'
import { loadManifest, saveManifest } from './store'
import type { ManifestDocument } from './types'

/** A bounded, self-describing Markdown document; no PDF or other attachments are sent. */
export const MAX_SHARED_MARKDOWN_BYTES = 4 * 1024 * 1024
export type SharedMarkdown = {
  kind: 'paper' | 'note'
  title: string
  body: string
  /** A sender's claim about the original source, not verified by the recipient. */
  sourceSha256?: string
  sourceFormat?: 'pdf' | 'markdown' | 'text' | 'docx'
  citation?: ApprovedCitation
}
type Saved = { kind: 'paper' | 'note'; id: string; title: string; indexUpdated: boolean; decision: 'added' | 'unchanged' }
const idPart = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const unsafe = () => new Error('This Markdown cannot be shared or added because it is invalid or may contain clinical data or credentials.')

function decodedForScreening(value: string): string {
  // Screen common encodings as well as the literal text; never rewrite the shared text.
  let decoded = value
  for (let i = 0; i < 3; i++) {
    try { const next = decodeURIComponent(decoded); if (next === decoded) break; decoded = next } catch { break }
  }
  for (let i = 0; i < 3; i++) {
    const next = decoded.replace(/&#(?:x([\da-f]+)|(\d+));/gi, (match, hex: string | undefined, dec: string | undefined) => {
      const n = Number.parseInt(hex ?? dec ?? '', hex ? 16 : 10)
      return Number.isInteger(n) && n >= 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : match
    }).replace(/&(?:amp|lt|gt|quot|apos);/gi, match => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[match.toLowerCase()] ?? match)
    if (next === decoded) break
    decoded = next
  }
  return decoded
}

function assertSafe(text: string): void {
  if (hasSensitiveContent(text) || hasSensitiveContent(decodedForScreening(text))) throw unsafe()
}

function citationForShare(value: unknown): ApprovedCitation | undefined {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unsafe()
  const record = value as Record<string, unknown>
  if (Object.keys(record).some(key => !['url', 'source', 'publishedAt'].includes(key))) throw unsafe()
  let citation: ApprovedCitation
  try { citation = validateCitation(record as unknown as ApprovedCitation) } catch { throw unsafe() }
  assertSafe(Object.values(citation).join('\n'))
  return citation
}

/** Screen the complete immutable Markdown document before revealing or persisting it. */
export function screenSharedMarkdown(bytes: Buffer): SharedMarkdown {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_SHARED_MARKDOWN_BYTES) throw unsafe()
  let raw: string
  try { raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { throw unsafe() }
  if (!raw.startsWith('---\n') || raw.includes('\0') || /[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(raw)) throw unsafe()
  const end = raw.indexOf('\n---\n', 4)
  if (end < 0 || end > 8192 || raw[end + 5] !== '\n') throw unsafe()
  let value: unknown
  try { value = JSON.parse(raw.slice(4, end)) } catch { throw unsafe() }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unsafe()
  const header = value as Record<string, unknown>
  if (Object.keys(header).some(key => !['hypothesis', 'kind', 'title', 'sourceSha256', 'sourceFormat', 'citation'].includes(key)) || header.hypothesis !== 1 ||
      (header.kind !== 'paper' && header.kind !== 'note') || typeof header.title !== 'string' || !header.title.trim() ||
      header.title !== header.title.trim() || header.title.length > 500 || /[\r\n\x00-\x1f\x7f]/.test(header.title)) throw unsafe()
  const body = raw.slice(end + 6)
  if (!body.trim()) throw unsafe()
  if (header.sourceFormat !== undefined && !['pdf', 'markdown', 'text', 'docx'].includes(String(header.sourceFormat))) throw unsafe()
  if (header.kind === 'paper' && ((header.sourceFormat === undefined || header.sourceFormat === 'pdf') && !/^## Page 1(?:\n|$)/.test(body) || typeof header.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(header.sourceSha256))) throw unsafe()
  if (header.kind === 'note' && (header.sourceSha256 !== undefined || header.sourceFormat !== undefined || header.citation !== undefined)) throw unsafe()
  const citation = citationForShare(header.citation)
  assertSafe(raw)
  assertSafe(`${header.title}\n${body}`)
  return { kind: header.kind, title: header.title, body, ...(typeof header.sourceSha256 === 'string' ? { sourceSha256: header.sourceSha256 } : {}), ...(header.sourceFormat ? { sourceFormat: header.sourceFormat as SharedMarkdown['sourceFormat'] } : {}), ...(citation ? { citation } : {}) }
}

function encodeSharedMarkdown(document: SharedMarkdown): Buffer {
  const { kind, title, body, sourceSha256, sourceFormat, citation } = document
  const header = { hypothesis: 1, kind, title, ...(sourceSha256 ? { sourceSha256 } : {}), ...(sourceFormat ? { sourceFormat } : {}), ...(citation ? { citation } : {}) }
  const bytes = Buffer.from(`---\n${JSON.stringify(header)}\n---\n\n${body}`, 'utf8')
  screenSharedMarkdown(bytes)
  return bytes
}

async function boundedSelectedFile(directory: string, file: string): Promise<Buffer> {
  const base = await realpath(directory)
  const parent = await realpath(path.dirname(file))
  if (parent !== base && !parent.startsWith(base + path.sep)) throw unsafe()
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > MAX_SHARED_MARKDOWN_BYTES) throw unsafe()
    const chunks: Buffer[] = []
    let total = 0
    while (total <= MAX_SHARED_MARKDOWN_BYTES) {
      const chunk = Buffer.allocUnsafe(Math.min(65536, MAX_SHARED_MARKDOWN_BYTES + 1 - total))
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null)
      if (!bytesRead) break
      total += bytesRead
      if (total > MAX_SHARED_MARKDOWN_BYTES) throw unsafe()
      chunks.push(chunk.subarray(0, bytesRead))
    }
    return Buffer.concat(chunks, total)
  } finally { await handle.close() }
}

/** Build a selected-item snapshot without local frontmatter, files or annotations. */
export async function prepareSharedMarkdown(root: string, kind: 'paper' | 'note', id: string): Promise<{ title: string; bytes: Buffer; name: 'paper.md' | 'note.md' }> {
  if (!['paper', 'note'].includes(kind) || typeof id !== 'string' || id.length > 160 || !id.split('/').every(part => idPart.test(part)) || (kind === 'note' && id.includes('/'))) throw new Error('Select a library item to share.')
  if (kind === 'note') {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(await boundedSelectedFile(notesDir(root), path.join(notesDir(root), `${id}.md`)))
    assertSafe(raw)
    const parsed = parseFrontmatter(raw)
    const title = typeof parsed?.data.title === 'string' ? parsed.data.title.trim() : id
    const body = parsed?.body ?? raw
    return { title, bytes: encodeSharedMarkdown({ kind, title, body }), name: 'note.md' }
  }
  const doc = (await loadManifest(root)).documents[id]
  if (!doc || doc.id !== id || !/^[a-f0-9]{64}$/.test(doc.sourceSha256)) throw new Error('Select an imported paper to share.')
  const file = path.resolve(doc.markdownPath)
  if (![studyMarkdownPath(root, id), legacyMarkdownPath(root, id)].some(expected => path.resolve(expected) === file)) throw unsafe()
  const raw = new TextDecoder('utf-8', { fatal: true }).decode(await boundedSelectedFile(referencesDir(root), file))
  assertSafe(raw)
  const parsed = parseFrontmatter(raw)
  const unpaged = isUnpagedSource(doc.method)
  const start = parsed?.body.search(/^## Page 1(?:\n|$)/m) ?? -1
  if (!parsed || (!unpaged && start < 0) || parsed.data.id !== id || parsed.data.kind !== 'reference') throw unsafe()
  const title = doc.title.trim()
  const reported = parsed.data.reported_source_sha256
  const sourceSha256 = (doc.method === 'shared-markdown' || doc.method === 'shared-text') && typeof reported === 'string' ? reported : doc.sourceSha256
  const reportedFormat = doc.method === 'local-text' ? parsed.data.sourceFormat : parsed.data.reported_source_format
  const sourceFormat = typeof reportedFormat === 'string' && ['pdf', 'markdown', 'text', 'docx'].includes(reportedFormat) ? reportedFormat as SharedMarkdown['sourceFormat'] : undefined
  if (unpaged && sourceFormat !== 'markdown' && sourceFormat !== 'text' && sourceFormat !== 'docx') throw unsafe()
  // Keep the original wire allowlist. Local identifiers and retrieval metadata stay here.
  const local = parsed.data.citation as ApprovedCitation | undefined
  const citation = local === undefined ? undefined : citationForShare({ url: local?.url, source: local?.source, publishedAt: local?.publishedAt })
  const body = unpaged ? unpagedSourceText(parsed.body, doc.method) : parsed.body.slice(start)
  const bytes = encodeSharedMarkdown({ kind, title, body, sourceSha256, ...(sourceFormat ? { sourceFormat } : {}), ...(citation ? { citation } : {}) })
  return { title, bytes, name: 'paper.md' }
}

let pending: Promise<unknown> = Promise.resolve()

/** Save only the screened, explicitly approved bytes. Repeated transfers are idempotent. */
export function saveSharedMarkdown(root: string, bytes: Buffer, canProceed: () => boolean = () => true): Promise<Saved> {
  const snapshot = Buffer.from(bytes)
  const work = pending.then(async () => {
    const saved = await withLibraryMutation(root, () => save(root, snapshot, canProceed))
    const index = await reindex(root, 'import').catch(() => null)
    return { ...saved, indexUpdated: index?.ok ?? false }
  })
  pending = work.catch(() => undefined)
  return work
}

async function save(root: string, bytes: Buffer, canProceed: () => boolean): Promise<Omit<Saved, 'indexUpdated'>> {
  const item = screenSharedMarkdown(bytes)
  if (!canProceed()) throw new Error('Saving was cancelled.')
  const digest = sha256(bytes)
  const base = `shared-${digest}`
  if (item.kind === 'note') {
    for (let suffix = 1; suffix <= 100; suffix++) {
      const id = suffix === 1 ? base : `${base}-${suffix}`
      const existing = await readNote(root, id)
      if (existing && existing.title === item.title) {
        const file = path.join(notesDir(root), `${id}.md`)
        const prior = parseFrontmatter((await boundedSelectedFile(notesDir(root), file)).toString('utf8'))
        if (prior?.body === item.body) {
          return { kind: 'note', id, title: item.title, decision: 'unchanged' }
        }
      }
      if (existing) continue
      try {
        await saveNote(root, { title: item.title, body: item.body, newId: id, preserveBody: true }, canProceed)
        return { kind: 'note', id, title: item.title, decision: 'added' }
      } catch (error) {
        if (error instanceof Error && error.message.includes('already exists')) continue
        throw error
      }
    }
    throw new Error('Unable to choose a unique note identifier.')
  }
  const manifest = await loadManifest(root)
  const existing = manifest.documents[base]
  if (existing) {
    if (!['shared-markdown', 'shared-text'].includes(existing.method) || existing.sourceSha256 !== digest) throw new Error('A different item already uses this identifier.')
    const expectedPath = path.join(referencesDir(root), `${base}.md`)
    if (path.resolve(existing.markdownPath) !== path.resolve(expectedPath)) throw unsafe()
    const prior = parseFrontmatter((await boundedSelectedFile(referencesDir(root), expectedPath)).toString('utf8'))
    const expectedBody = `${SHARED_SOURCE_LEAD}${item.body}`
    if (!prior || prior.data.title !== item.title || !prior.body.startsWith('\n') || prior.body.slice(1) !== expectedBody) throw new Error('The existing shared paper has changed.')
    return { kind: 'paper', id: base, title: existing.title, decision: 'unchanged' }
  }
  const file = path.join(referencesDir(root), `${base}.md`)
  const now = new Date().toISOString()
  const unpaged = item.sourceFormat === 'markdown' || item.sourceFormat === 'text' || item.sourceFormat === 'docx'
  const method = unpaged ? 'shared-text' : 'shared-markdown'
  const pageCount = unpaged ? 0 : [...item.body.matchAll(/^## Page \d+(?:\n|$)/gm)].length
  const body = `${SHARED_SOURCE_LEAD}${item.body}`
  const data = {
    id: base, kind: 'reference', title: item.title, version: 1,
    ...(item.citation ? { citation: item.citation } : {}),
    reported_source_sha256: item.sourceSha256,
    ...(item.sourceFormat ? { reported_source_format: item.sourceFormat } : {}),
    source: { pdf: '', sha256: digest, pages: pageCount, bytes: bytes.length },
    conversion: { method, poppler: null, content_sha256: sha256(body) },
    versions: [{ version: 1, source_sha256: digest, content_sha256: sha256(body), method, at: now }],
    links: extractedLinks(item.body),
  }
  const markdown = `---\n${stringify(data, { lineWidth: 0, sortMapEntries: true }).trimEnd()}\n---\n\n${body}`
  await mkdir(referencesDir(root), { recursive: true, mode: 0o700 })
  if (!canProceed()) throw new Error('Saving was cancelled.')
  const handle = await open(file, 'wx', 0o600)
  let committed = false
  try {
    try { await handle.writeFile(markdown) } finally { await handle.close() }
    if (!canProceed()) throw new Error('Saving was cancelled.')
    const document: ManifestDocument = { id: base, pdfPath: '', sourceSha256: digest, version: 1, method, markdownPath: file, title: item.title, updatedAt: now }
    manifest.documents[base] = document
    await saveManifest(root, manifest)
    committed = true
  } finally { if (!committed) await rm(file, { force: true }) }
  return { kind: 'paper', id: base, title: item.title, decision: 'added' }
}
