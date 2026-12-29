import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }) }))
import { changeDiscovery, readDiscoveries } from './discoveries'
import { parsePubmedAbstracts, runWatch, type Registry } from './watch'

const registry: Registry = { schedule: { weekday: 'sunday', time: '21:00', timezone: 'UTC' }, searches: [{ id: 'feed', kind: 'feed', url: 'https://example.com/feed', allow: ['example.com'], withinDays: 8, titleIncludes: [], enabled: true }] }
const feed = (body: string) => `<rss><channel>${body}</channel></rss>`
const item = (title: string, url: string) => `<item><title>${title}</title><link>${url}</link><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate><description>Summary</description></item>`

describe('discovery review', () => {
  it('retains and deduplicates unseen items across empty and failed runs, and persists decisions', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'discovery-'))
    const run = (day: number, fetcher: typeof fetch) => runWatch({ root, registry, now: new Date(`2026-12-${day}T12:00:00Z`), fetch: fetcher })
    await run(28, async () => new Response(feed(item('Paper', 'https://example.com/paper') + item('Clinic letter', 'https://example.com/private'))))
    const staged = await readFile(path.join(root, 'ingestion', '2026-12-28T120000Z', 'feed', 'items.json'), 'utf8')
    expect(staged).not.toContain('Clinic letter')
    await run(29, async () => new Response(feed(item('Paper', 'https://example.com/paper'))))
    await run(30, async () => new Response(feed('')))
    await run(31, async () => new Response('', { status: 503 }))
    const queue = await readDiscoveries(root)
    expect(queue.items.map((entry) => entry.title)).toEqual(['Paper'])
    expect(queue.latest?.searches[0].ok).toBe(false)
    const key = queue.items[0].key
    await changeDiscovery(root, { key, action: 'reject' })
    expect((await readDiscoveries(root)).items).toHaveLength(0)
    await changeDiscovery(root, { key, action: 'undo' })
    expect((await readDiscoveries(root)).items).toHaveLength(1)
    await changeDiscovery(root, { key, action: 'accept' })
    expect((await readDiscoveries(root)).items).toHaveLength(0)
  })
  it('uses only EFetch abstract text and preserves structured labels', () => {
    const result = parsePubmedAbstracts('<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>123</PMID><Article><Abstract><AbstractText Label="BACKGROUND">Actual <i>abstract</i>.</AbstractText><AbstractText Label="RESULTS">Found &amp; verified.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>')
    expect(result.get('123')).toBe('BACKGROUND: Actual abstract .\n\nRESULTS: Found & verified.')
    expect(result.has('124')).toBe(false)
  })
})

it('updates a large cached history for completed, modified and removed runs without stale decisions', async () => {
  const { mkdir, rm, writeFile } = await import('node:fs/promises')
  const root = await mkdtemp(path.join(tmpdir(), 'discovery-cache-'))
  const ingestion = path.join(root, 'ingestion')
  const folder = (n: number) => path.join(ingestion, `2026-01-01T000000Z-${n + 2}`)
  const create = async (n: number, titles: string[], ok = true) => {
    const dir = folder(n)
    await mkdir(path.join(dir, 'feed'), { recursive: true })
    await writeFile(path.join(dir, 'feed/items.json'), JSON.stringify({ items: titles.map((title, i) => ({ id: `${n}-${i}`, title, url: `https://example.test/${n}/${i}`, publishedAt: null, summary: 'Synthetic summary' })) }))
    await writeFile(path.join(dir, 'run.json'), JSON.stringify({ startedAt: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(), searches: [{ id: 'feed', kind: 'feed', ok }] }))
  }
  for (let n = 0; n < 150; n++) await create(n, Array.from({ length: 5 }, (_, i) => `Finding ${n}-${i}`))
  const first = await readDiscoveries(root)
  expect(first.items).toHaveLength(750)
  expect((await readDiscoveries(root)).items).toEqual(first.items)
  await changeDiscovery(root, { key: first.items[0].key, action: 'reject' })
  expect((await readDiscoveries(root)).items).toHaveLength(749)
  const pending = folder(153)
  await mkdir(path.join(pending, 'feed'), { recursive: true })
  await writeFile(path.join(pending, 'feed/items.json'), JSON.stringify({ items: [{ id: 'pending', title: 'Pending completion', url: 'https://example.test/pending', publishedAt: null, summary: 'Synthetic', extra: 'Clinic letter' }] }))
  expect((await readDiscoveries(root)).items).toHaveLength(749)
  await writeFile(path.join(pending, 'run.json'), JSON.stringify({ startedAt: '2026-02-02T00:00:00Z', searches: [{ id: 'feed', kind: 'feed', ok: true }] }))
  const completed = await readDiscoveries(root)
  expect(completed.items).toHaveLength(750)
  expect(completed.items[0].title).toBe('Pending completion')
  expect(completed.items[0]).not.toHaveProperty('extra')
  await rm(pending, { recursive: true })
  const duplicate = folder(154)
  await mkdir(path.join(duplicate, 'feed'), { recursive: true })
  const older = first.items.find((entry) => entry.key !== first.items[0].key)!
  await writeFile(path.join(duplicate, 'feed/items.json'), JSON.stringify({ items: [{ id: 'same', title: 'Newer version', url: older.url, publishedAt: null, summary: 'Synthetic' }] }))
  await writeFile(path.join(duplicate, 'run.json'), JSON.stringify({ startedAt: '2026-02-03T00:00:00Z', searches: [{ id: 'feed', kind: 'feed', ok: true }] }))
  expect((await readDiscoveries(root)).items.filter((entry) => entry.key === older.key)).toHaveLength(1)
  await rm(duplicate, { recursive: true })
  expect((await readDiscoveries(root)).items.find((entry) => entry.key === older.key)?.title).toBe(older.title)
  await create(150, [])
  await create(151, ['Ignored failed run'], false)
  expect((await readDiscoveries(root)).items).toHaveLength(749)
  // An incomplete run is retried when another process finishes writing it.
  const incomplete = folder(152)
  await mkdir(path.join(incomplete, 'feed'), { recursive: true })
  await writeFile(path.join(incomplete, 'run.json'), JSON.stringify({ startedAt: '2026-02-01T00:00:00Z', searches: [{ id: 'feed', kind: 'feed', ok: true }] }))
  expect((await readDiscoveries(root)).items).toHaveLength(749)
  await writeFile(path.join(incomplete, 'feed/items.json'), JSON.stringify({ items: [{ id: 'new', title: 'New finding', url: 'https://example.test/new', publishedAt: null, summary: 'Synthetic' }, { id: 'private', title: 'Clinic letter', url: 'https://example.test/private', publishedAt: null, summary: 'Private' }] }))
  let queue = await readDiscoveries(root)
  expect(queue.items).toHaveLength(750)
  expect(queue.items[0].title).toBe('New finding')
  expect(queue.items.some((entry) => entry.title === 'Clinic letter')).toBe(false)
  // A rewritten item file invalidates the cached run even when run.json is unchanged.
  await writeFile(path.join(incomplete, 'feed/items.json'), JSON.stringify({ items: [{ id: 'new', title: 'Revised finding', url: 'https://example.test/new', publishedAt: null, summary: 'Synthetic' }] }))
  queue = await readDiscoveries(root)
  expect(queue.items[0].title).toBe('Revised finding')
  await rm(incomplete, { recursive: true })
  queue = await readDiscoveries(root)
  expect(queue.items).toHaveLength(749)
  expect(queue.items.some((entry) => entry.title === 'Revised finding')).toBe(false)
  await rm(root, { recursive: true, force: true })
})

it('returns only sanitized torrent identifiers to the review and never caches private magnet metadata', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const root = await mkdtemp(path.join(tmpdir(), 'discovery-magnet-'))
  const dir = path.join(root, 'ingestion/2026-01-01T000000Z')
  await mkdir(path.join(dir, 'feed'), { recursive: true })
  const hash = '0123456789abcdef0123456789abcdef01234567'
  await writeFile(path.join(dir, 'feed/items.json'), JSON.stringify({ items: [
    { id: 'private tracker', title: 'Study https://private.example/path?token=secret', url: `magnet:?xt=urn:btih:${hash}&tr=https%3A%2F%2Ftracker.example%2Fsecret`, summary: 'credential', publishedAt: null },
    { id: 'unsafe', title: 'Report', url: `magnet:?xt=urn:btih:${'1'.repeat(40)}&dn=clinic%20letter`, summary: '', publishedAt: null },
  ] }))
  await writeFile(path.join(dir, 'run.json'), JSON.stringify({ startedAt: '2026-01-01T00:00:00Z', searches: [{ id: 'feed', kind: 'feed', ok: true }] }))
  const first = await readDiscoveries(root)
  expect(first.items).toHaveLength(1)
  expect(first.items[0].url).toBe(`magnet:?xt=urn:btih:${hash}`)
  expect(first.items[0].title).toBe('Torrent finding')
  expect(JSON.stringify(first.items)).not.toMatch(/private|tracker|secret|credential/i)
  expect((await readDiscoveries(root)).items).toEqual(first.items)
  await changeDiscovery(root, { key: first.items[0].key, action: 'edit', title: 'Edited', url: `${first.items[0].url}&tr=https%3A%2F%2Ftracker.example%2Fsecret` })
  const decision = await readFile(path.join(root, 'ingestion/review.json'), 'utf8')
  expect(decision).not.toMatch(/tracker|secret/i)
  expect((await readDiscoveries(root)).items[0].url).toBe(first.items[0].url)
})


it('shows torrent findings as selectable text, never a magnet link, in the latest-run UI', async () => {
  const { SearchManager } = await import('../../components/search-manager')
  const magnet = `magnet:?xt=urn:btih:${'a'.repeat(40)}`
  const html = renderToStaticMarkup(createElement(SearchManager, {
    initial: { schedule: { weekday: 'sunday', time: '21:00', timezone: 'UTC' }, searches: [] },
    latest: { dir: 'run', startedAt: '2026-12-28T00:00:00Z', finishedAt: '2026-12-28T00:00:00Z', searches: [{ id: 'feed', kind: 'feed' as const, ok: true, error: null, staged: 1, items: [{ id: 'one', title: 'Finding', url: magnet, publishedAt: null }] }] },
  }))
  expect(html).toContain(magnet)
  expect(html).not.toContain(`href="${magnet}`)
})
