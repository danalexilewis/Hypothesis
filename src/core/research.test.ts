import { exactReference } from './reference-identity'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../../app/api/research/route'
import { getResearchItem, type ResearchItem } from './research'
import { manifestPath, writeJson } from './paths'
import { registryPath } from './watch'

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'research-'))
  vi.stubEnv('HYPOTHESIS_ROOT', root)
})
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  await rm(root, { recursive: true, force: true })
})

function post(q = 'alpine soil', providers = ['pubmed', 'europepmc']) {
  return POST(new Request('http://localhost/api/research', { method: 'POST', body: JSON.stringify({ q, providers }) }))
}
const europe = (result: unknown[]) => Response.json({ resultList: { result } })

it('merges exact identifiers, ranks phrase then coverage then recency, and leaves the registry and staging alone', async () => {
  await writeJson(registryPath(root), { searches: [] })
  const before = await readFile(registryPath(root))
  const calls: URL[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    calls.push(url)
    if (input.includes('esearch.fcgi')) return Response.json({ esearchresult: { idlist: ['123', '456'] } })
    if (input.includes('esummary.fcgi'))
      return Response.json({
        result: {
          '123': {
            title: 'Alpine soil ecology',
            articleids: [{ idtype: 'doi', value: '10.1234/ONE' }],
            authors: [{ name: 'Smith A' }],
          },
          '456': { title: 'Soil communities', pubdate: '2026' },
        },
      })
    if (input.includes('efetch.fcgi')) return new Response('<PubmedArticleSet/>')
    return europe([
      { id: 'PMC1', source: 'PMC', title: 'Alpine soil ecology', doi: '10.1234/one', abstractText: 'Alpine gradients' },
      { id: '456', source: 'MED', title: 'Soil communities' },
      {
        id: '789',
        source: 'MED',
        title: 'Soil microbes',
        abstractText: 'Alpine gradients',
        firstPublicationDate: '2025',
      },
      { id: '999', source: 'MED', title: 'Soil communities', firstPublicationDate: '2024' },
    ])
  })
  const { items, errors }: { items: ResearchItem[]; errors: string[] } = await (await post()).json()
  expect(errors).toEqual([])
  expect(calls.find((url) => url.searchParams.has('term'))?.searchParams.get('term')).toBe('alpine soil')
  expect(calls.some((url) => url.searchParams.has('reldate'))).toBe(false)
  expect(calls.find((url) => url.searchParams.has('query'))?.searchParams.get('query')).toBe('alpine soil')
  expect(items.map((item) => item.pmid)).toEqual(['123', '789', '456', '999'])
  expect(items[0]).toMatchObject({
    doi: '10.1234/one',
    authors: 'Smith A',
    matchedTitle: ['alpine', 'soil'],
    matchedAbstract: ['alpine'],
  })
  expect(items[0].links.map((link) => link.id)).toEqual(['123', 'PMC:PMC1'])
  expect(items[2].links).toHaveLength(2)
  expect(items[2].abstract).toBeNull()
  expect(await readdir(root)).toEqual(['watch'])
  expect(await readFile(registryPath(root))).toEqual(before)
  const key = items[0].key
  expect(getResearchItem(key)).toMatchObject({
    pmid: '123',
    doi: '10.1234/one',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC1/',
  })
  vi.stubEnv('HYPOTHESIS_ROOT', root + '-other')
  expect(getResearchItem(key)).toBeUndefined()
  vi.stubEnv('HYPOTHESIS_ROOT', root)
  vi.useFakeTimers()
  vi.advanceTimersByTime(16 * 60_000)
  expect(getResearchItem(key)).toBeUndefined()
})

it('rejects unsafe or missing terms and unknown providers before requesting metadata', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  for (const q of ['', 'clinic%20letter', 'x'.repeat(1001)]) expect((await post(q)).status).toBe(400)
  expect((await post('soil', [])).status).toBe(400)
  expect((await post('soil', ['feed'])).status).toBe(400)
  expect(fetcher).not.toHaveBeenCalled()
})

it('reports partial failure without disclosing the provider error and screens returned metadata', async () => {
  vi.stubGlobal('fetch', async (input: string) => {
    if (input.includes('esearch.fcgi')) throw Error('private detail')
    return europe([
      { source: 'MED', id: '1', title: 'Safe' },
      { source: 'MED', id: '2', title: 'Unsafe', abstractText: 'clinic letter' },
    ])
  })
  const result = await (await post()).json()
  expect(result.errors).toEqual(['PubMed search failed. Try again.'])
  expect(result.items).toHaveLength(1)
  expect(result.items[0].title).toBe('Safe')
})

it('uses only selected providers and distinguishes an empty response from a failure', async () => {
  const fetcher = vi.fn(async () => europe([]))
  vi.stubGlobal('fetch', fetcher)
  expect(await (await post('soil', ['europepmc'])).json()).toEqual({ items: [], errors: [] })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('matches approved citation identifiers, keeping conflicting versions separate and ignoring body references', async () => {
  const markdownPath = path.join(root, 'paper.md')
  await writeFile(
    markdownPath,
    '---\ncitation:\n  url: https://pubmed.ncbi.nlm.nih.gov/1/\n  doi: 10.1234/test\n---\nCites 10.1234/other',
  )
  await writeJson(manifestPath(root), { documents: { local: { id: 'local', pdfPath: 'paper.pdf', markdownPath } } })
  vi.stubGlobal('fetch', async () =>
    europe([
      { source: 'MED', id: '1', title: 'Soil', doi: '10.1234/test' },
      { source: 'MED', id: '2', title: 'Soil', doi: '10.1234/test' },
      { source: 'MED', id: '3', title: 'Soil', doi: '10.1234/other' },
    ]),
  )
  const { items } = await (await post('soil', ['europepmc'])).json()
  expect(items.map((item: ResearchItem) => item.knownId)).toEqual(['local', undefined, undefined])
})

it('requires one matching identifier without conflicting versions for a cited work', () => {
  const target = { doi: '10.1234/a', pmid: '123' }
  const other = { doi: '10.1234/b', pmid: '456' }
  expect(exactReference(target, [other])).toBeUndefined()
  expect(exactReference(target, [other, target])).toEqual(target)
  expect(exactReference(target, [{ pmid: target.pmid }])).toEqual({ pmid: '123' })
  expect(exactReference(target, [{ ...target, doi: other.doi }])).toBeUndefined()
  expect(exactReference(target, [{ ...target, pmid: other.pmid }])).toBeUndefined()
  expect(exactReference({ doi: target.doi }, [target, { ...target, pmid: '789' }])).toBeUndefined()
})
