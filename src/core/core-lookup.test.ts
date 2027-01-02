import { afterEach, expect, it, vi } from 'vitest'
import { POST } from '../../app/api/research/core/route'

const doi = '10.1109/TSE.2017.2786222'
function search(body: unknown = { doi }) {
  return POST(new Request('http://localhost/api/research/core', { method: 'POST', body: JSON.stringify(body) }))
}
afterEach(() => vi.unstubAllGlobals())

it('sends only a quoted DOI and returns canonical CORE links with no downloaded content', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    Response.json({
      totalHits: 1,
      results: [
        {
          doi: doi.toLowerCase(),
          id: 8420741,
          pubmedId: 456,
          downloadUrl: 'https://core.ac.uk/download/151177764.pdf',
          fullText: 'private',
          links: ['https://bad.example/'],
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  expect(await (await search({ doi, pmid: '456' })).json()).toEqual({
    record: 'https://core.ac.uk/works/8420741',
    reader: 'https://core.ac.uk/reader/151177764',
  })
  expect(fetcher).toHaveBeenCalledTimes(1)
  const [input, init] = fetcher.mock.calls[0]
  const url = new URL(String(input))
  expect(url.origin + url.pathname).toBe('https://api.core.ac.uk/v3/search/works/')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    q: 'doi:"' + doi.toLowerCase() + '"',
    limit: '2',
    exclude: 'fullText,abstract,references',
  })
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', headers: { accept: 'application/json' } })
})

it('refuses unsafe identifiers or additional fields locally', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  for (const body of [{ doi: '10.9999/mrn-ABC123' }, { doi: 'title' }, { doi, notes: 'private' }, { pmid: '123' }])
    expect((await search(body)).status).toBe(400)
  expect(fetcher).not.toHaveBeenCalled()
})

it('distinguishes missing, ambiguous, conflicting and unavailable results and ignores untrusted URLs', async () => {
  const work = { doi, id: 123, downloadUrl: 'https://example.org/secret.pdf' }
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  for (const [results, pattern] of [
    [[], /No CORE/],
    [[work, work], /multiple/],
    [[{ ...work, doi: '10.1111/other' }], /did not match/],
    [[{ ...work, pubmedId: '555' }], /did not match/],
    [[{ ...work, id: '../private' }], /unavailable/],
  ] as const) {
    fetcher.mockResolvedValueOnce(Response.json({ totalHits: results.length, results }))
    expect((await (await search({ doi, pmid: '456' })).json()).message).toMatch(pattern)
  }
  fetcher.mockResolvedValueOnce(Response.json({ totalHits: 1, results: [work] }))
  expect(await (await search()).json()).toEqual({ record: 'https://core.ac.uk/works/123' })
  fetcher.mockRejectedValueOnce(Error('sensitive request'))
  expect((await search()).status).toBe(502)
})

it('observes the public API cooldown without retrying', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 429, headers: { 'retry-after': '15' } }))
  vi.stubGlobal('fetch', fetcher)
  expect((await search()).status).toBe(429)
  expect((await search()).status).toBe(429)
  expect(fetcher).toHaveBeenCalledTimes(1)
})
