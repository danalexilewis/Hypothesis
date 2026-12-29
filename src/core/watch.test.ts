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
import { readDiscoveries } from './discoveries'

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
  it('saves, runs, stages, and reads Europe PMC core results with only supplied screened metadata', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lewis-europepmc-'))
    const saved = await writeRegistry(root, {
      schedule,
      searches: [
        { id: 'europe-thyroid', kind: 'europepmc', query: 'EXT_ID:12345 OR EXT_ID:54321', retmax: 10, enabled: true },
        { id: 'pubmed-thyroid', kind: 'pubmed', query: 'thyroid[tiab]', retmax: 10, reldate: 8, enabled: true },
      ],
    })
    expect(saved.searches[0].kind).toBe('europepmc')
    const calls: URL[] = []
    const result = await runWatch({
      root,
      now: new Date('2026-12-28T08:00:00.000Z'),
      registry: saved,
      fetch: async (input) => {
        const url = new URL(String(input))
        calls.push(url)
        if (url.hostname === 'eutils.ncbi.nlm.nih.gov' && url.pathname.endsWith('/esearch.fcgi')) {
          return new Response(JSON.stringify({ esearchresult: { idlist: ['12345'] } }))
        }
        if (url.hostname === 'eutils.ncbi.nlm.nih.gov' && url.pathname.endsWith('/esummary.fcgi')) {
          return new Response(JSON.stringify({ result: { '12345': { title: 'Same PubMed paper', source: 'Example Journal', authors: [{ name: 'Author A' }] } } }))
        }
        if (url.hostname === 'eutils.ncbi.nlm.nih.gov' && url.pathname.endsWith('/efetch.fcgi')) {
          return new Response('<PubmedArticle><PMID>12345</PMID><Abstract><AbstractText>PubMed source abstract.</AbstractText></Abstract></PubmedArticle>')
        }
        return new Response(JSON.stringify({
          resultList: { result: [
            {
              id: '12345', source: 'MED', pmid: '12345', title: 'Thyroid study',
              authorString: 'Author A; Author B', journalTitle: 'Fallback Journal',
              journalInfo: { journal: { title: 'Nested Journal' } },
              firstPublicationDate: '2026-12-27',
              abstractText: '<h4>BACKGROUND</h4>Observed pattern.<h4>RESULTS</h4>Measured result, p &lt; 0.05 &amp; n &gt; 10.',
              fullTextUrlList: { fullTextUrl: [{ url: 'https://private.example/full?token=ignore' }] },
              unexpectedField: 'Clinic letter, patient identifier',
            },
            { id: '54321', source: 'MED', pmid: '54321', title: 'Record without abstract', firstPublicationDate: '2026-12', abstractText: null },
            { id: 'PMC7654321', source: 'PMC', pmcid: 'PMC7654321', title: 'Open PMC article', firstPublicationDate: '2026-11-02' },
            { id: '99999', source: 'MED', pmid: '99999', title: 'Unsafe metadata example', abstractText: 'This is a clinic letter with identifiers.' },
          ] },
        }))
      },
    })
    expect(calls).toHaveLength(4)
    expect(calls[0].hostname).toBe('www.ebi.ac.uk')
    expect(calls[0].pathname).toBe('/europepmc/webservices/rest/search')
    expect(calls[0].searchParams.get('query')).toBe('(EXT_ID:12345 OR EXT_ID:54321) sort_date:y')
    expect(calls[0].searchParams.get('format')).toBe('json')
    expect(calls[0].searchParams.get('resultType')).toBe('core')
    expect(calls[0].searchParams.get('pageSize')).toBe('10')
    const latest = await readLatestRun(root)
    expect(latest?.searches[0].kind).toBe('europepmc')
    expect(latest?.searches[0].items.map((item) => item.id)).toEqual(['MED:12345', 'MED:54321', 'PMC:PMC7654321'])
    expect(latest?.searches[0].items[0]).toMatchObject({
      source: 'Europe PMC',
      url: 'https://pubmed.ncbi.nlm.nih.gov/12345/',
      summary: expect.stringContaining('Nested Journal'),
      abstract: 'BACKGROUND\nObserved pattern.\nRESULTS\nMeasured result, p < 0.05 & n > 10.',
    })
    expect(latest?.searches[0].items[2].url).toBe('https://pmc.ncbi.nlm.nih.gov/articles/PMC7654321/')
    expect(latest?.searches[1].items[0].url).toBe('https://pubmed.ncbi.nlm.nih.gov/12345/')
    expect(latest?.searches[0].items[1].abstract).toBeNull()
    const stagedText = await readFile(path.join(result.dir, 'europe-thyroid', 'items.json'), 'utf8')
    expect(stagedText).not.toMatch(/private\.example|unexpectedField|Clinic letter|identifiers/)
    const discoveries = await readDiscoveries(root)
    expect(discoveries.items.map((item) => item.kind)).toEqual(['europepmc', 'europepmc', 'europepmc'])
    expect(discoveries.items[0].abstract).toBe('BACKGROUND\nObserved pattern.\nRESULTS\nMeasured result, p < 0.05 & n > 10.')
    expect(discoveries.items[1].abstract).toBeNull()
    expect(JSON.stringify(discoveries.items)).not.toContain('private.example')
  })

  it('bounds Europe PMC query and result count settings', () => {
    expect(loadRegistry({ schedule, searches: [feed(), { id: 'old-pubmed', kind: 'pubmed', query: 'thyroid', retmax: 25, reldate: 8, enabled: true }] }).searches.map((search) => search.kind)).toEqual(['feed', 'pubmed'])
    expect(() => loadRegistry({ schedule, searches: [{ id: 'epmc', kind: 'europepmc', query: ' ', retmax: 10, enabled: true }] })).toThrow(/query/)
    expect(() => loadRegistry({ schedule, searches: [{ id: 'epmc', kind: 'europepmc', query: 'term', retmax: 101, enabled: true }] })).toThrow(/1 to 100/)
    expect(() => loadRegistry({ schedule, searches: [{ id: 'epmc', kind: 'europepmc', query: 'x'.repeat(1001), retmax: 10, enabled: true }] })).toThrow(/1000 characters/)
    expect(() => loadRegistry({ schedule, searches: [{ id: 'epmc', kind: 'europepmc', query: 'clinic letter', retmax: 10, enabled: true }] })).toThrow(/could not be saved/)
  })

  it('stops oversized feed responses while streaming instead of buffering them', async () => {
    const oversized = new Uint8Array(5_000_001)
    const fetchImpl: typeof fetch = async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(oversized); controller.close() } }))
    await expect(getAllowed('https://www.who.int/feed', ['www.who.int'], fetchImpl)).rejects.toThrow(/larger than 5 MB/)
  })
  it('refuses a host that is not on the allow list, including after a redirect', async () => {
    expect(() => assertAllowed('http://www.who.int/feed', ['www.who.int'])).toThrow(/https/)
    expect(() => assertAllowed('https://name:password@www.who.int/feed', ['www.who.int'])).toThrow(/credentials/)
    expect(() => assertAllowed('https://www.who.int/feed?token=secret', ['www.who.int'])).toThrow(/credentials/)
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
        if (url.includes('efetch.fcgi')) return new Response('<PubmedArticle><PMID>43236245</PMID><Abstract><AbstractText>Real abstract.</AbstractText></Abstract></PubmedArticle>')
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
      items: { publishedAt: string; summary: string; abstract: string }[]
    }
    expect(paper.items[0].publishedAt).toBe('2027-02-01T00:00:00.000Z')
    expect(paper.items[0].summary).toContain('Zheng K')
    expect(paper.items[0].abstract).toBe('Real abstract.')
    expect(serviceUnit(root)).toContain(`ExecStart="${path.join(root, 'bin', 'hypothesis')}" watch run`)
  })

  it('writes a registry and refuses a feed whose host is not allowed', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'lewis-registry-'))
    const saved = await writeRegistry(root, { schedule, searches: [feed()] })
    expect(saved.searches[0].enabled).toBe(true)
    await expect(writeRegistry(root, { schedule, searches: [{ ...feed(), allow: ['example.com'] }] })).rejects.toThrow(/allow list/)
  })
})

it('stages only a screened info-hash identifier from torrent feeds', async () => {
  const hash = '0123456789abcdef0123456789abcdef01234567'
  const canonical = `magnet:?xt=urn:btih:${hash}`
  const xml = `<rss><channel>
    <item><title>Research paper</title><link>https://example.test/article</link><enclosure url="magnet:?xt=urn:btih:${hash}&amp;tr=https%3A%2F%2Fsecret.example%2Fpasskey123&amp;dn=Private+name" /><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate><description>https://secret.example/private?token=hidden</description></item>
    <item><title>Bad hash</title><enclosure url="magnet:?xt=urn:btih:abc&amp;tr=https%3A%2F%2Fsecret.example"/><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate></item>
    <item><title>Encoded patient %4d%52%4e%3a%20ABC123</title><enclosure url="${canonical}"/><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate></item>
    <item><title>Unsafe URL</title><enclosure url="magnet:?xt=urn:btih:1111111111111111111111111111111111111111&amp;dn=clinic%20letter"/><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate></item>
    <item><title>Private torrent</title><link>https://tracker.example/private.torrent?passkey=hidden</link><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate></item>
    <item><title>Public article</title><link>https://example.test/article</link><pubDate>Mon, 28 Dec 2026 05:00:00 GMT</pubDate></item>
  </channel></rss>`
  const root = await mkdtemp(path.join(tmpdir(), 'torrent-feed-'))
  const result = await runWatch({ root, registry: { schedule, searches: [feed()] }, now: new Date('2026-12-28T12:00:00Z'), fetch: async () => new Response(xml) })
  const saved = await readFile(path.join(result.dir, 'who-news/items.json'), 'utf8')
  const items = JSON.parse(saved).items
  expect(items.map((entry: { url: string }) => entry.url)).toEqual([canonical, 'https://example.test/article'])
  expect(items[0].summary).toBe('')
  expect(saved).not.toMatch(/secret|passkey|hidden|Private.name|ABC123/i)
  const atom = `<feed><entry><title>Another</title><link rel="enclosure" href="magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&amp;tr=https%3A%2F%2Ftracker.test"/><published>2026-12-28T05:00:00Z</published></entry></feed>`
  const selected = selectFeedItems(parseFeed(atom), feed(), new Date('2026-12-28T12:00:00Z'))
  expect(selected.staged[0].url).toBe(`magnet:?xt=urn:btih:${'0'.repeat(40)}`)
  expect(selectFeedItems(parseFeed(atom.replace('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA!')), feed(), new Date('2026-12-28T12:00:00Z')).staged).toHaveLength(0)
})
