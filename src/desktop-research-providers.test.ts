import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { test: connect, lookup, download } = createRequire(import.meta.url)('../tools/desktop/research/providers.cjs')
const doi = '10.5555/fiction'
const credentials = { openalex: 'secret-222', unpaywall: 'reader+test@example.org' }
const landing = 'https://eprints.whiterose.ac.uk/id/eprint/12345/'
const pdf = landing + '1/article.pdf'
const manuscript = {
  version: 'acceptedVersion', license: 'cc-by',
  url_for_landing_page: landing + '?token=private#secret', url_for_pdf: pdf,
}
const record = { doi, oa_locations: [
  manuscript, manuscript,
  { version: 'submittedVersion', url_for_landing_page: 'https://preprints.example.org/123' },
  { version: 'publishedVersion', url_for_landing_page: 'https://publisher.example.org/123', url_for_pdf: 'https://publisher.example.org/123.pdf' },
] }
const work = { doi: 'https://doi.org/' + doi, id: 'https://openalex.org/W12345', locations: [], has_content: { pdf: true } }
function network() {
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('desktop research providers', () => {
  it('tests against the same public DOI, with no full text call or credentials in a failure', async () => {
    const fetcher = network().mockResolvedValueOnce(Response.json({ ...record, doi: '10.7717/peerj.4375' }))
      .mockResolvedValueOnce(new Response(credentials.openalex, { status: 403 }))
    await connect('unpaywall', credentials.unpaywall)
    await expect(connect('openalex', credentials.openalex)).rejects.toThrow(/^Connection rejected\. Check Research sources in Settings\.$/)
    expect(fetcher).toHaveBeenCalledTimes(2)
    for (const [url] of fetcher.mock.calls) expect(url).toContain('10.7717/peerj.4375')
  })

  it('keeps distinct versions and deduplicates locations, with no download before selection', async () => {
    const fetcher = network().mockResolvedValueOnce(Response.json(record)).mockResolvedValueOnce(Response.json(work))
    const result = await lookup({ doi }, credentials)
    expect(result.errors).toEqual([])
    expect(result.copies).toMatchObject([
      { version: 'published', downloadable: false },
      { version: 'accepted', host: 'eprints.whiterose.ac.uk', landing, license: 'cc-by', downloadable: true },
      { version: 'submitted', downloadable: false },
      { version: 'unknown', metered: true, provider: 'openalex', downloadable: true },
    ])
    expect(fetcher).toHaveBeenCalledTimes(2)
    const [unpaywall, alex] = fetcher.mock.calls
    expect(String(unpaywall[0])).toBe('https://api.unpaywall.org/v2/' + doi + '?email=reader%2Btest%40example.org')
    expect(unpaywall[1]?.headers).toEqual({ accept: 'application/json' })
    expect(String(alex[0])).toMatch(/^https:\/\/api\.openalex\.org\/works\/doi:10\.5555\/fiction\?select=/)
    expect(alex[1]?.headers).toMatchObject({ authorization: 'Bearer secret-222' })
    for (const marker of [...Object.values(credentials), 'private', 'secret']) expect(JSON.stringify(result)).not.toContain(marker)
    fetcher.mockResolvedValueOnce(new Response('%PDF-local')).mockResolvedValueOnce(new Response('%PDF-cache'))
    expect(await download(result.copies[1], credentials)).toEqual(Buffer.from('%PDF-local'))
    expect(await download(result.copies[3], credentials)).toEqual(Buffer.from('%PDF-cache'))
    expect(fetcher.mock.calls[2][0]).toBe(pdf)
    expect(fetcher.mock.calls[2][1]?.headers).toEqual({ accept: 'application/pdf' })
    expect(fetcher.mock.calls[3][0]).toBe('https://content.openalex.org/works/W12345.pdf')
    expect(fetcher.mock.calls[3][1]?.headers).toMatchObject({ authorization: 'Bearer secret-222' })
    for (const [, options] of fetcher.mock.calls) expect(options).toMatchObject({ redirect: 'error', credentials: 'omit' })
  })

  it('combines duplicate sources and offers a canonical record for unsupported PDF-only copies', async () => {
    network().mockResolvedValueOnce(Response.json(record)).mockResolvedValueOnce(Response.json({
      ...work, has_content: {}, locations: [
        { is_oa: true, landing_page_url: landing, pdf_url: pdf, version: 'acceptedVersion' },
        { is_oa: true, pdf_url: 'https://publisher.example.org/article.pdf?token=private' },
      ],
    }))
    const result = await lookup({ doi }, credentials)
    expect(result.copies).toHaveLength(4)
    expect(result.copies[1]).toMatchObject({ provider: 'unpaywall', downloadable: true })
    expect(result.copies[3]).toMatchObject({ provider: 'openalex', downloadable: false, landing: 'https://doi.org/' + doi })
    expect(JSON.stringify(result)).not.toContain('private')
  })

  it('keeps one card for a deposit and its preview, preserving other versions', async () => {
    network().mockResolvedValueOnce(Response.json({ doi, oa_locations: [manuscript] }))
      .mockResolvedValueOnce(Response.json({
        ...work, has_content: {}, locations: ['acceptedVersion', 'publishedVersion'].map(version => ({
          is_oa: true, landing_page_url: landing, version,
        })),
      }))
    expect((await lookup({ doi }, credentials)).copies).toMatchObject([
      { landing, version: 'published', downloadable: false },
      { landing, version: 'accepted', downloadable: true },
    ])
  })

  it('checks PMID and DOI identity, rejecting ambiguous matches and keeping successful responses', async () => {
    const fetcher = network().mockResolvedValueOnce(Response.json({ ...work, ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/123' } }))
      .mockResolvedValueOnce(Response.json(record)).mockResolvedValueOnce(Response.json({ ...work, ids: { doi: '10.5555/different' } }))
    expect((await lookup({ pmid: '123' }, { openalex: credentials.openalex })).copies).toHaveLength(1)
    expect(fetcher.mock.calls[0][0]).toContain('/works/pmid:123?')
    const result = await lookup({ doi }, credentials)
    expect(result.copies).toHaveLength(3)
    expect(result.errors[0]).toMatch(/OpenAlex.*do not match/)
    await lookup({ doi: '10.1234/../other' }, credentials)
    await lookup({ pmid: '1?abc' }, credentials)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('does not surface private or credential-bearing links, closed copies, or untrusted download URLs', async () => {
    const urls = ['https://127.1/path','http://example.org','https://localhost','https://a:b@example.org',
      'https://example.org:3000/', 'https://example.org/secret%2D222', 'https://example.org/reader%2Btest%40example.org']
    const fetcher = network().mockResolvedValueOnce(Response.json({ ...work, has_content: {}, locations: [
      ...urls.map(landing_page_url => ({ is_oa: true, landing_page_url })),
      { is_oa: false, landing_page_url: landing, pdf_url: pdf },
      { is_oa: true, landing_page_url: landing, pdf_url: pdf.replace('.uk/', '.uk.example.org/'), license: credentials.openalex },
    ] }))
    const result = await lookup({ doi }, { openalex: credentials.openalex })
    expect(result.copies).toHaveLength(1)
    expect(result.copies[0]).toMatchObject({ downloadable: false, landing, license: undefined })
    await expect(download({ downloadable: true, pdf: 'https://localhost/file.pdf' }, credentials)).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('bounds declared and streamed sizes, rejects redirects, non-PDF bodies and raw network errors', async () => {
    const fetcher = network().mockResolvedValueOnce(new Response('', { headers: { 'content-length': '20971521' } }))
      .mockResolvedValueOnce(new Response(new Uint8Array(1048577)))
      .mockResolvedValueOnce(Response.redirect('https://other.example.org'))
      .mockResolvedValueOnce(new Response('<html>'))
      .mockRejectedValueOnce(new Error(credentials.openalex))
    const copy = { downloadable: true, pdf }
    await expect(download(copy, credentials)).rejects.toThrow('too large')
    expect((await lookup({ doi }, { openalex: credentials.openalex })).errors[0]).toContain('too large')
    await expect(download(copy, credentials)).rejects.toThrow('unavailable')
    await expect(download(copy, credentials)).rejects.toThrow('not return a PDF')
    await expect(download(copy, credentials)).rejects.toThrow(/^Source unavailable\.$/)
    expect(fetcher).toHaveBeenCalledTimes(5)
  })

  it('aborts a stalled lookup and skips cancelled operations', async () => {
    vi.useFakeTimers()
    const fetcher = network().mockImplementationOnce((_, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Error('aborted')))
    }))
    const pending = lookup({ doi }, { openalex: credentials.openalex })
    await vi.advanceTimersByTimeAsync(10000)
    expect((await pending).errors[0]).toContain('timed out')
    expect((await lookup({ doi }, credentials, AbortSignal.abort())).errors[0]).toContain('cancelled')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('honours retry hints without retrying automatically', async () => {
    vi.useFakeTimers()
    const fetcher = network().mockResolvedValueOnce(new Response('', { status: 429, headers: { 'retry-after': '15' } }))
      .mockResolvedValueOnce(Response.json(work))
    const options = { openalex: credentials.openalex }
    expect((await lookup({ doi }, options)).errors[0]).toContain('15 seconds')
    await vi.advanceTimersByTimeAsync(2000)
    expect((await lookup({ doi }, options)).errors[0]).toContain('13 seconds')
    await vi.advanceTimersByTimeAsync(13000)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect((await lookup({ doi }, options)).copies).toHaveLength(1)
  })
})
