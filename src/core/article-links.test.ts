import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { articleAddress, originalUrl } from './article-address'
import { articleLink, parseArticleLink } from './article-links'
import { readDiscoveries } from './discoveries'
import { studyDocument } from './document'
import { linkForPaper, openArticle } from './open-article'
import { sha256 } from './paths'
import { searchReferences } from './reference-search'
import { emptyManifest, saveManifest } from './store'

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'article-links-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))
const doi = '10.5555/sample(2)'
const href = 'hypothesis://article/doi/10.5555/sample%282%29'
async function library(name: string, id: string) {
  const dir = path.join(root, name)
  const text = 'Alpine surveys\nDOI: ' + doi + '\nAbstract\nAn example.'
  const manifest = emptyManifest()
  const sourceSha256 = sha256(text)
  const doc = {
    id,
    title: 'Alpine surveys',
    pdfPath: id + '.pdf',
    method: 'poppler' as const,
    markdownPath: path.join(root, name + '.md'),
    updatedAt: '',
    version: 1,
    sourceSha256,
  }
  const { markdown } = studyDocument({
    ...doc,
    fileName: doc.pdfPath,
    sourceSha: sourceSha256,
    bytes: text.length,
    pages: [{ number: 1, text }],
    poppler: null,
    previous: undefined,
    now: '',
  })
  await writeFile(doc.markdownPath, markdown)
  manifest.documents[id] = doc
  await saveManifest(dir, manifest)
  return { dir, doc }
}

it('resolves the same reader and MCP link in two libraries before any network request', async () => {
  const fetcher = vi.fn()
  for (const [name, id] of [
    ['david', 'own copy'],
    ['reader', 'folder/edition'],
  ]) {
    const { dir, doc } = await library(name, id)
    expect(await linkForPaper(dir, doc)).toBe(href)
    expect((await searchReferences(dir, { offset: 0, limit: 5 })).works[0].articleLink).toBe(href)
    expect(await openArticle(dir, href + '?page=1', fetcher)).toEqual({
      href: '/references/' + id.replace(' ', '%20') + '#page-1',
    })
    expect(await openArticle(dir, articleLink({ hash: doc.sourceSha256 }), fetcher)).toEqual({
      href: '/references/' + id.replace(' ', '%20'),
    })
  }
  expect(fetcher).not.toHaveBeenCalled()
})

it('queues one screened exact match with its DOI and PMID, without import or indexing', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      hitCount: 1,
      resultList: { result: [{ source: 'MED', id: '42', pmcid: 'PMC77', title: 'Alpine surveys', doi }] },
    }),
  )
  const result = await openArticle(root, href, fetcher)
  const { items } = await readDiscoveries(root)
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ doi, pmid: '42', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC77/' })
  expect(result.href).toBe('/?view=findings&finding=' + items[0].key)
  expect(await openArticle(root, 'hypothesis://article/pmid/42', fetcher)).toEqual(result)
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect((await readdir(root)).sort()).toEqual(['ingestion', 'library'])
})

it('queues an offline DOI once and does not send a fingerprint to external services', async () => {
  const fetcher = vi.fn(async () => {
    throw Error()
  })
  const first = await openArticle(root, href, fetcher)
  expect(await openArticle(root, href, fetcher)).toEqual(first)
  expect((await readDiscoveries(root)).items[0].title).toBe('DOI ' + doi)
  const hash = 'a'.repeat(64)
  expect((await openArticle(root, articleLink({ hash }), fetcher)).href).toBe('/?view=findings&shared=' + hash)
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('uses exact Crossref metadata when Europe PMC has no entry', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ resultList: { result: [] } }))
    .mockResolvedValueOnce(Response.json({ message: { DOI: doi, title: ['Software study'] } }))
  await openArticle(root, href, fetcher)
  expect((await readDiscoveries(root)).items[0]).toMatchObject({ doi, source: 'Crossref', title: 'Software study' })
  expect(String(fetcher.mock.calls[1][0])).toMatch(/^https:\/\/api\.crossref\.org\/works\//)
})

it.each([
  'https://evil.example',
  'hypothesis://other/pmid/1',
  'hypothesis://article/pmid/0',
  href + '?url=http://host',
  href + '?page=-1',
  href + '#x',
  href + '%2F..%2Ffoo',
  href + '%0a',
  'hypothesis://article/doi/10.9999/mrn-ABC123',
  'hypothesis://article/doi/10.5555/%zz',
])('rejects invalid article links before lookup %s', async (raw) => {
  expect(parseArticleLink(raw)).toBeNull()
  const fetcher = vi.fn()
  await expect(openArticle(root, raw, fetcher)).rejects.toThrow()
  expect(fetcher).not.toHaveBeenCalled()
  expect(await readdir(root)).toEqual([])
})

it('pairs portable citations with public URLs without sending tracking or arbitrary addresses', async () => {
  const { dir } = await library('reader', 'local')
  const work = (await searchReferences(dir, { offset: 0, limit: 5 })).works[0]
  expect(work.originalUrl).toBe('https://doi.org/10.5555/sample%282%29')
  expect(articleAddress(work.originalUrl + '?tracking=123')).toBe(work.articleLink)
  expect(articleAddress(href + '?page=7')).toBe(href + '?page=7')
  const pubmed = articleLink({ pmid: '42' })
  expect(articleAddress(originalUrl(pubmed)!)).toBe(pubmed)
  expect(originalUrl(articleLink({ hash: 'a'.repeat(64) }))).toBeNull()
  for (const query of [
    'https://doi.org.example/10.5555/x',
    'https://user@doi.org/10.5555/x',
    'agent research',
    '10.5555/x',
  ])
    expect(articleAddress(query)).toBeUndefined()
})
