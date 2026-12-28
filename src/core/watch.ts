import { execFile } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { sha256, writeJson } from './paths'

const exec = promisify(execFile)

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const
const CALENDAR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const PUBMED_HOST = 'eutils.ncbi.nlm.nih.gov'
const REDIRECT = new Set([301, 302, 303, 307, 308])
const MAX_BODY = 5_000_000

export type Weekday = (typeof WEEKDAYS)[number]

export interface Schedule {
  weekday: Weekday
  time: string
  timezone: string
}

export interface FeedSearch {
  id: string
  kind: 'feed'
  url: string
  allow: string[]
  withinDays: number
  titleIncludes: string[]
  enabled: boolean
}

export interface PubmedSearch {
  id: string
  kind: 'pubmed'
  query: string
  retmax: number
  reldate: number
  enabled: boolean
}

export type Search = FeedSearch | PubmedSearch

export interface Registry {
  schedule: Schedule
  searches: Search[]
}

export interface StagedItem {
  id: string
  title: string
  url: string
  publishedAt: string | null
  summary: string
}

export interface SearchReport {
  id: string
  kind: Search['kind']
  ok: boolean
  error: string | null
  staged: number
  undated: number
  outsideWindow: number
  titleSkipped: number
}

export interface RunResult {
  dir: string
  stamp: string
  startedAt: string
  finishedAt: string
  searches: SearchReport[]
}

interface FeedCandidate {
  title: string
  url: string
  publishedAt: string | null
  summary: string
  dated: boolean
}

export function registryPath(root: string): string {
  return path.join(root, 'watch', 'registry.json')
}

export function ingestionDir(root: string): string {
  return path.join(root, 'ingestion')
}

export function loadRegistry(raw: unknown): Registry {
  if (!raw || typeof raw !== 'object') throw new Error('The watch registry must be a JSON object.')
  const record = raw as { schedule?: unknown; searches?: unknown }
  const schedule = loadSchedule(record.schedule)
  if (!Array.isArray(record.searches)) throw new Error('The watch registry needs a searches list.')
  const seen = new Set<string>()
  const searches = record.searches.map((entry) => {
    const search = loadSearch(entry)
    if (seen.has(search.id)) throw new Error(`Search id ${search.id} is repeated.`)
    seen.add(search.id)
    return search
  })
  return { schedule, searches }
}

export async function writeRegistry(root: string, raw: unknown): Promise<Registry> {
  const registry = loadRegistry(raw)
  await writeJson(registryPath(root), registry)
  return registry
}

export async function readLatestRun(root: string): Promise<{
  dir: string
  startedAt: string
  finishedAt: string
  searches: Array<SearchReport & { items: StagedItem[] }>
} | null> {
  let pointer: { dir?: string }
  try {
    pointer = JSON.parse(await readFile(path.join(ingestionDir(root), 'latest.json'), 'utf8')) as { dir?: string }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  if (!pointer.dir || !/^[\w-]+$/.test(pointer.dir)) return null
  const run = JSON.parse(await readFile(path.join(ingestionDir(root), pointer.dir, 'run.json'), 'utf8')) as {
    startedAt: string
    finishedAt: string
    searches: SearchReport[]
  }
  const searches = []
  for (const search of run.searches ?? []) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(search.id)) continue
    let items: StagedItem[] = []
    try {
      const file = JSON.parse(
        await readFile(path.join(ingestionDir(root), pointer.dir, search.id, 'items.json'), 'utf8'),
      ) as { items?: StagedItem[] }
      items = Array.isArray(file.items) ? file.items : []
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    searches.push({ ...search, items })
  }
  return { dir: pointer.dir, startedAt: run.startedAt, finishedAt: run.finishedAt, searches }
}

export async function readRegistry(root: string): Promise<Registry> {
  let raw: string
  try {
    raw = await readFile(registryPath(root), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('watch/registry.json is missing.')
    }
    throw error
  }
  return loadRegistry(JSON.parse(raw) as unknown)
}

export function onCalendar(schedule: Schedule): string {
  const index = WEEKDAYS.indexOf(schedule.weekday)
  return `${CALENDAR[index]} *-*-* ${schedule.time}:00`
}

export function stampName(now: Date): string {
  const iso = now.toISOString()
  return `${iso.slice(0, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`
}

export function assertAllowed(url: string, allow: readonly string[]): void {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error(`${url} is not a URL.`)
  }
  if (parsed.protocol !== 'https:') throw new Error(`${parsed.hostname} was not fetched because the URL is not https.`)
  const host = parsed.hostname.toLowerCase()
  if (!allow.some((entry) => entry.toLowerCase() === host)) {
    throw new Error(`${host} is not on the allow list.`)
  }
}

export async function getAllowed(
  url: string,
  allow: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  let current = url
  for (let hop = 0; hop < 4; hop += 1) {
    assertAllowed(current, allow)
    const response = await fetchImpl(current, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
        'user-agent': 'hypothesis-watch',
      },
      signal: AbortSignal.timeout(20_000),
    })
    if (REDIRECT.has(response.status)) {
      const location = response.headers.get('location')
      if (!location) throw new Error(`The redirect from ${current} had no location.`)
      current = new URL(location, current).toString()
      continue
    }
    if (!response.ok) throw new Error(`${current} returned ${response.status}.`)
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > MAX_BODY) throw new Error(`${current} is larger than 5 MB.`)
    return new TextDecoder('utf-8').decode(bytes)
  }
  throw new Error(`${url} redirected too many times.`)
}

export function parseFeed(xml: string): FeedCandidate[] {
  const items: FeedCandidate[] = []
  const pattern = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi
  for (const match of xml.matchAll(pattern)) {
    const block = match[2]
    const title = textOf(block, ['title'])
    const url = linkOf(block)
    if (!title && !url) continue
    const published = textOf(block, ['pubDate', 'published', 'updated', 'date'])
    const parsed = published ? Date.parse(published) : Number.NaN
    items.push({
      title: title || url,
      url,
      publishedAt: Number.isNaN(parsed) ? null : new Date(parsed).toISOString(),
      summary: clip(strip(textOf(block, ['description', 'summary', 'content']))),
      dated: !Number.isNaN(parsed),
    })
  }
  return items
}

export function selectFeedItems(
  items: FeedCandidate[],
  search: FeedSearch,
  now: Date,
): { staged: StagedItem[]; undated: number; outsideWindow: number; titleSkipped: number } {
  const cutoff = now.getTime() - search.withinDays * 24 * 60 * 60 * 1000
  const needles = search.titleIncludes.map((needle) => needle.toLowerCase())
  let undated = 0
  let outsideWindow = 0
  let titleSkipped = 0
  const staged: StagedItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    if (!item.dated || !item.publishedAt) {
      undated += 1
      continue
    }
    if (Date.parse(item.publishedAt) < cutoff) {
      outsideWindow += 1
      continue
    }
    if (needles.length > 0 && !needles.some((needle) => item.title.toLowerCase().includes(needle))) {
      titleSkipped += 1
      continue
    }
    const id = sha256(item.url || item.title).slice(0, 16)
    if (seen.has(id)) continue
    seen.add(id)
    staged.push({
      id,
      title: item.title,
      url: item.url,
      publishedAt: item.publishedAt,
      summary: item.summary,
    })
  }
  return { staged, undated, outsideWindow, titleSkipped }
}

export async function runWatch(options: {
  root: string
  registry?: Registry
  now?: Date
  fetch?: typeof fetch
}): Promise<RunResult> {
  const registry = options.registry ?? (await readRegistry(options.root))
  const now = options.now ?? new Date()
  const startedAt = now.toISOString()
  const fetchImpl = options.fetch ?? fetch
  const base = stampName(now)
  const folder = await emptyStamp(ingestionDir(options.root), base)
  const reports: SearchReport[] = []
  for (const search of registry.searches) {
    if (!search.enabled) continue
    const report = await runSearch(search, folder, now, fetchImpl)
    reports.push(report)
  }
  const finishedAt = new Date().toISOString()
  await writeJson(path.join(folder, 'run.json'), {
    startedAt,
    finishedAt,
    schedule: registry.schedule,
    searches: reports,
  })
  await writeJson(path.join(ingestionDir(options.root), 'latest.json'), {
    dir: path.basename(folder),
    startedAt,
    finishedAt,
  })
  return { dir: folder, stamp: path.basename(folder), startedAt, finishedAt, searches: reports }
}

export function serviceUnit(root: string): string {
  return `[Unit]
Description=Hypothesis weekly search
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory=${root}
Environment=HYPOTHESIS_ROOT=${root}
Environment=PATH=/home/dan/.local/share/mise/installs/node/22.24.0/bin:/home/dan/.local/bin:/usr/bin:/bin
ExecStart=${path.join(root, 'bin', 'hypothesis')} watch run
TimeoutStartSec=180
`
}

export function timerUnit(schedule: Schedule): string {
  return `[Unit]
Description=Hypothesis weekly search

[Timer]
OnCalendar=${onCalendar(schedule)}
Timezone=${schedule.timezone}
Persistent=true
Unit=hypothesis-watch.service

[Install]
WantedBy=timers.target
`
}

export async function installWatch(root: string, unitDir = path.join(homedir(), '.config', 'systemd', 'user')): Promise<void> {
  const registry = await readRegistry(root)
  await mkdir(unitDir, { recursive: true })
  const { writeFile } = await import('node:fs/promises')
  await writeFile(path.join(unitDir, 'hypothesis-watch.service'), serviceUnit(root))
  await writeFile(path.join(unitDir, 'hypothesis-watch.timer'), timerUnit(registry.schedule))
}

export async function enableWatchTimer(): Promise<void> {
  await exec('systemctl', ['--user', 'daemon-reload'])
  await exec('systemctl', ['--user', 'disable', '--now', 'lewis-watch.timer']).catch(() => undefined)
  await exec('systemctl', ['--user', 'enable', '--now', 'hypothesis-watch.timer'])
}

export async function watchStatus(root: string): Promise<string> {
  const registry = await readRegistry(root)
  const enabled = registry.searches.filter((search) => search.enabled)
  let latest = 'none'
  try {
    const pointer = JSON.parse(await readFile(path.join(ingestionDir(root), 'latest.json'), 'utf8')) as { dir?: string }
    if (pointer.dir) latest = pointer.dir
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return [
    `Schedule: ${registry.schedule.weekday} ${registry.schedule.time} ${registry.schedule.timezone}`,
    `Calendar: ${onCalendar(registry.schedule)}`,
    `Searches: ${enabled.length} enabled of ${registry.searches.length}`,
    `Latest: ${latest}`,
  ].join('\n')
}

async function runSearch(search: Search, folder: string, now: Date, fetchImpl: typeof fetch): Promise<SearchReport> {
  const dir = path.join(folder, search.id)
  await mkdir(dir, { recursive: true })
  try {
    const outcome =
      search.kind === 'feed' ? await runFeed(search, now, fetchImpl) : await runPubmed(search, fetchImpl)
    await writeJson(path.join(dir, 'items.json'), {
      id: search.id,
      kind: search.kind,
      ok: true,
      error: null,
      ...counts(outcome),
      items: outcome.staged,
    })
    return { id: search.id, kind: search.kind, ok: true, error: null, ...counts(outcome) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const empty = { staged: 0, undated: 0, outsideWindow: 0, titleSkipped: 0 }
    await writeJson(path.join(dir, 'items.json'), {
      id: search.id,
      kind: search.kind,
      ok: false,
      error: message,
      ...empty,
      items: [],
    })
    return { id: search.id, kind: search.kind, ok: false, error: message, ...empty }
  }
}

function counts(outcome: { staged: StagedItem[]; undated: number; outsideWindow: number; titleSkipped: number }) {
  return {
    staged: outcome.staged.length,
    undated: outcome.undated,
    outsideWindow: outcome.outsideWindow,
    titleSkipped: outcome.titleSkipped,
  }
}

async function runFeed(search: FeedSearch, now: Date, fetchImpl: typeof fetch) {
  const xml = await getAllowed(search.url, search.allow, fetchImpl)
  return selectFeedItems(parseFeed(xml), search, now)
}

async function runPubmed(search: PubmedSearch, fetchImpl: typeof fetch) {
  const searchUrl = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi')
  searchUrl.searchParams.set('db', 'pubmed')
  searchUrl.searchParams.set('retmode', 'json')
  searchUrl.searchParams.set('retmax', String(search.retmax))
  searchUrl.searchParams.set('sort', 'pub_date')
  searchUrl.searchParams.set('datetype', 'edat')
  searchUrl.searchParams.set('reldate', String(search.reldate))
  searchUrl.searchParams.set('term', search.query)
  searchUrl.searchParams.set('tool', 'lewis')
  const found = JSON.parse(await getAllowed(searchUrl.toString(), [PUBMED_HOST], fetchImpl)) as {
    esearchresult?: { idlist?: unknown }
  }
  const ids = Array.isArray(found.esearchresult?.idlist)
    ? found.esearchresult.idlist.filter((id): id is string => typeof id === 'string' && /^\d+$/.test(id))
    : []
  if (ids.length === 0) return { staged: [], undated: 0, outsideWindow: 0, titleSkipped: 0 }
  const summaryUrl = new URL('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi')
  summaryUrl.searchParams.set('db', 'pubmed')
  summaryUrl.searchParams.set('retmode', 'json')
  summaryUrl.searchParams.set('id', ids.join(','))
  summaryUrl.searchParams.set('tool', 'lewis')
  const summary = JSON.parse(await getAllowed(summaryUrl.toString(), [PUBMED_HOST], fetchImpl)) as {
    result?: Record<string, unknown>
  }
  const result = summary.result ?? {}
  const staged: StagedItem[] = []
  for (const id of ids) {
    const row = result[id]
    if (!row || typeof row !== 'object') continue
    const record = row as {
      title?: unknown
      source?: unknown
      sortpubdate?: unknown
      pubdate?: unknown
      elocationid?: unknown
      authors?: unknown
    }
    const authors = Array.isArray(record.authors)
      ? record.authors
          .map((author) => (author && typeof author === 'object' && 'name' in author ? String(author.name) : ''))
          .filter(Boolean)
          .join(', ')
      : ''
    staged.push({
      id,
      title: firstString(record.title) || `PMID ${id}`,
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
      publishedAt: pubmedInstant(firstString(record.sortpubdate), firstString(record.pubdate)),
      summary: [firstString(record.source), authors, firstString(record.elocationid)].filter(Boolean).join('. '),
    })
  }
  return { staged, undated: 0, outsideWindow: 0, titleSkipped: 0 }
}

async function emptyStamp(root: string, base: string): Promise<string> {
  await mkdir(root, { recursive: true })
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const name = suffix === 0 ? base : `${base}-${suffix + 1}`
    const dir = path.join(root, name)
    try {
      await mkdir(dir)
      return dir
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error(`Could not create a folder for ${base}.`)
}

function loadSchedule(raw: unknown): Schedule {
  if (!raw || typeof raw !== 'object') throw new Error('The watch schedule is missing.')
  const record = raw as { weekday?: unknown; time?: unknown; timezone?: unknown }
  if (typeof record.weekday !== 'string' || !WEEKDAYS.includes(record.weekday as Weekday)) {
    throw new Error('The schedule weekday must be a day name, such as sunday.')
  }
  if (typeof record.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(record.time)) {
    throw new Error('The schedule time must be HH:MM in 24-hour form.')
  }
  if (typeof record.timezone !== 'string' || record.timezone.trim() === '') {
    throw new Error('The schedule timezone is missing.')
  }
  try {
    Intl.DateTimeFormat('en', { timeZone: record.timezone })
  } catch {
    throw new Error(`${record.timezone} is not a known timezone.`)
  }
  return { weekday: record.weekday as Weekday, time: record.time, timezone: record.timezone }
}

function loadSearch(raw: unknown): Search {
  if (!raw || typeof raw !== 'object') throw new Error('A search entry must be an object.')
  const record = raw as Record<string, unknown>
  const id = searchId(record.id)
  const enabled = record.enabled === undefined ? true : record.enabled === true
  if (record.enabled !== undefined && typeof record.enabled !== 'boolean') {
    throw new Error(`Search ${id} has an enabled value that is not true or false.`)
  }
  if (record.kind === 'feed') return loadFeed(record, id, enabled)
  if (record.kind === 'pubmed') return loadPubmed(record, id, enabled)
  throw new Error(`Search ${id} has an unknown kind.`)
}

function loadFeed(record: Record<string, unknown>, id: string, enabled: boolean): FeedSearch {
  if (typeof record.url !== 'string') throw new Error(`Search ${id} needs a url.`)
  const allow = stringList(record.allow, `Search ${id} needs an allow list of hosts.`)
  assertAllowed(record.url, allow)
  return {
    id,
    kind: 'feed',
    url: record.url,
    allow,
    withinDays: positive(record.withinDays, 8, `Search ${id} withinDays`),
    titleIncludes: record.titleIncludes === undefined ? [] : stringList(record.titleIncludes, `Search ${id} titleIncludes`),
    enabled,
  }
}

function loadPubmed(record: Record<string, unknown>, id: string, enabled: boolean): PubmedSearch {
  if (typeof record.query !== 'string' || record.query.trim() === '') {
    throw new Error(`Search ${id} needs a query.`)
  }
  return {
    id,
    kind: 'pubmed',
    query: record.query,
    retmax: positive(record.retmax, 25, `Search ${id} retmax`, 100),
    reldate: positive(record.reldate, 8, `Search ${id} reldate`, 366),
    enabled,
  }
}

function searchId(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(raw)) {
    throw new Error('A search id must be lowercase words separated by hyphens.')
  }
  return raw
}

function stringList(raw: unknown, message: string): string[] {
  if (!Array.isArray(raw) || raw.some((entry) => typeof entry !== 'string' || entry.trim() === '')) {
    throw new Error(message)
  }
  return raw
}

function positive(raw: unknown, fallback: number, label: string, max = 366): number {
  if (raw === undefined) return fallback
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > max) {
    throw new Error(`${label} must be a whole number from 1 to ${max}.`)
  }
  return raw
}

function textOf(block: string, names: string[]): string {
  for (const name of names) {
    const match = new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${name}>`, 'i').exec(block)
    if (!match) continue
    const text = decode(match[1]).replace(/\s+/g, ' ').trim()
    if (text) return text
  }
  return ''
}

function linkOf(block: string): string {
  const text = textOf(block, ['link'])
  if (text && !text.startsWith('<')) return text
  const links = [...block.matchAll(/<(?:[\w-]+:)?link\b([^>]*)\/?>/gi)]
  let fallback = ''
  for (const link of links) {
    const href = /href\s*=\s*"([^"]+)"/i.exec(link[1])?.[1] ?? /href\s*=\s*'([^']+)'/i.exec(link[1])?.[1]
    if (!href) continue
    const rel = (/rel\s*=\s*"([^"]+)"/i.exec(link[1])?.[1] ?? '').toLowerCase()
    if (rel === '' || rel === 'alternate') return decode(href)
    if (!fallback && rel !== 'self') fallback = decode(href)
  }
  return fallback
}

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, digits: string) => String.fromCodePoint(parseInt(digits, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

function strip(value: string): string {
  return decode(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function clip(value: string): string {
  if (value.length <= 600) return value
  return `${value.slice(0, 599).trimEnd()}…`
}

function pubmedInstant(sortpubdate: string, pubdate: string): string | null {
  const match = /^(\d{4})\/(\d{2})\/(\d{2})(?: (\d{2}):(\d{2}))?/.exec(sortpubdate)
  if (match) {
    const [, year, month, day, hour = '00', minute = '00'] = match
    return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute))).toISOString()
  }
  if (!pubdate) return null
  const parsed = Date.parse(pubdate)
  return Number.isNaN(parsed) ? pubdate : new Date(parsed).toISOString()
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}
