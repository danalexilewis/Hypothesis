import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertAllowed,
  getAllowed,
  loadRegistry,
  onCalendar,
  parseFeed,
  readLatestRun,
  runWatch,
  selectFeedItems,
  serviceUnit,
  stampName,
  timerUnit,
  writeRegistry,
  type FeedSearch,
} from './watch'

const schedule = { weekday: 'sunday' as const, time: '21:00', timezone: 'Pacific/Auckland' }

const feed = (over: Partial<FeedSearch> = {}): FeedSearch => ({
  id: 'who-news',
  kind: 'feed',
  url: 'https://www.who.int/rss-feeds/news-english.xml',
  allow: ['www.who.int'],
  withinDays: 8,
  titleIncludes: [],
  enabled: true,
  ...over,
})

describe('watch schedule', () => {
  it('turns Sunday 21:00 into a systemd calendar', () => {
    expect(onCalendar(schedule)).toBe('Sun *-*-* 21:00:00')
    expect(stampName(new Date('2026-12-28T08:00:15.123Z'))).toBe('2026-12-28T080015Z')
  })

  it('rejects a clock that is not a day and a time', () => {
    expect(() => loadRegistry({ schedule: { weekday: 'someday', time: '21:00', timezone: 'Pacific/Auckland' }, searches: [] })).toThrow(
      /weekday/,
    )
    expect(() => loadRegistry({ schedule: { weekday: 'sunday', time: '9pm', timezone: 'Pacific/Auckland' }, searches: [] })).toThrow(
      /HH:MM/,
    )
  })
})

describe('watch fetch', () => {
  it('refuses a host that is not on the allow list, including after a redirect', async () => {
    expect(() => assertAllowed('http://www.who.int/feed', ['www.who.int'])).toThrow(/https/)
    const calls: string[] = []
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      calls.push(url)
      return new Response('', { status: 302, headers: { location: 'https://evil.example/taken' } })
    }
    await expect(getAllowed('https://www.who.int/feed', ['www.who.int'], fetchImpl)).rejects.toThrow(/evil.example/)
    expect(calls).toEqual(['https://www.who.int/feed'])
  })

  it('keeps this week’s matching feed items and writes one timestamped folder', async () => {
    const xml = `<?xml version="1.0"?>
      <rss><channel>
        <item>
          <title>Thyroid hormone note</title>
          <link>https://www.who.int/news/thyroid</link>
          <pubDate>Mon, 27 Dec 2026 05:00:00 GMT</pubDate>
          <description><![CDATA[<p>A short &amp; useful note.</p>]]></description>
        </item>
        <item>
          <title>Old wind farm order</title>
          <link>https://www.who.int/news/old</link>
          <pubDate>Mon, 01 Dec 2026 05:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Undated notice</title>
          <link>https://www.who.int/news/undated</link>
        </item>
      </channel></rss>`
    const selected = selectFeedItems(parseFeed(xml), feed({ titleIncludes: ['thyroid'] }), new Date('2026-12-28T08:00:00Z'))
    expect(selected.staged.map((item) => item.title)).toEqual(['Thyroid hormone note'])
    expect(selected.staged[0].summary).toBe('A short & useful note.')
    expect(selected.outsideWindow).toBe(1)
    expect(selected.undated).toBe(1)

    const root = await mkdtemp(path.join(tmpdir(), 'lewis-watch-'))
    const now = new Date('2026-12-28T08:00:15.000Z')
    const result = await runWatch({
      root,
      now,
      registry: { schedule, searches: [feed(), { ...feed(), id: 'broken', url: 'https://www.who.int/missing' }] },
      fetch: async (input) => {
        const url = String(input)
        if (url.endsWith('/missing')) return new Response('no', { status: 404 })
        return new Response(xml, { status: 200 })
      },
    })
    expect(result.stamp).toBe('2026-12-28T080015Z')
    expect(result.searches.map((search) => search.ok)).toEqual([true, false])
    const items = JSON.parse(await readFile(path.join(result.dir, 'who-news', 'items.json'), 'utf8')) as { items: { title: string }[] }
    expect(items.items.map((item) => item.title)).toEqual(['Thyroid hormone note'])
    const pointer = JSON.parse(await readFile(path.join(root, 'ingestion', 'latest.json'), 'utf8')) as { dir: string }
    expect(pointer.dir).toBe('2026-12-28T080015Z')
    const latest = await readLatestRun(root)
    expect(latest?.searches.map((search) => search.id)).toEqual(['who-news', 'broken'])
    expect(latest?.searches[0].items[0].title).toBe('Thyroid hormone note')
    expect(timerUnit(schedule)).toContain('Timezone=Pacific/Auckland')

    const pubmedRoot = await mkdtemp(path.join(tmpdir(), 'lewis-pubmed-'))
    const pubmed = await runWatch({
      root: pubmedRoot,
      now: new Date('2026-12-28T08:00:00.000Z'),
      registry: {
        schedule,
        searches: [{ id: 'pubmed-thyroid', kind: 'pubmed', query: 'thyroid[tiab]', retmax: 25, reldate: 8, enabled: true }],
      },
      fetch: async (input) => {
        const url = String(input)
        if (url.includes('esearch.fcgi')) {
          return new Response(JSON.stringify({ esearchresult: { idlist: ['43236245'] } }), { status: 200 })
        }
        return new Response(
          JSON.stringify({
            result: {
              uids: ['43236245'],
              '43236245': {
                title: 'A thyroid paper',
                source: 'Thyroid',
                sortpubdate: '2027/02/01 00:00',
                pubdate: '2027 Feb',
                elocationid: 'doi: 10.1000/example',
                authors: [{ name: 'Zheng K' }],
              },
            },
          }),
          { status: 200 },
        )
      },
    })
    const paper = JSON.parse(await readFile(path.join(pubmed.dir, 'pubmed-thyroid', 'items.json'), 'utf8')) as {
      items: { publishedAt: string; summary: string }[]
    }
    expect(paper.items[0].publishedAt).toBe('2027-02-01T00:00:00.000Z')
    expect(paper.items[0].summary).toContain('Zheng K')
    expect(serviceUnit(root)).toContain(`ExecStart=${path.join(root, 'bin', 'hypothesis')} watch run`)
  })

  it('writes a registry and refuses a feed whose host is not allowed', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lewis-registry-'))
    const saved = await writeRegistry(root, { schedule, searches: [feed()] })
    expect(saved.searches[0].enabled).toBe(true)
    await expect(writeRegistry(root, { schedule, searches: [{ ...feed(), allow: ['example.com'] }] })).rejects.toThrow(/allow list/)
  })
})
