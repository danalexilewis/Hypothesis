import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { changeDiscovery, readDiscoveries } from './discoveries'
import { identifierOf, saveLink } from './saved-links'

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'links-')) })
afterEach(() => rm(root, { recursive: true, force: true }))

const offline = vi.fn(async () => { throw Error('offline') }) as unknown as typeof fetch
const save = (url: string, fetcher = offline) => saveLink(root, { url }, fetcher)
const waiting = async () => (await readDiscoveries(root)).items

it('recognises article addresses', () => {
  const id = (url: string) => identifierOf(new URL(url))
  expect(id('https://pubmed.ncbi.nlm.nih.gov/123/')).toMatchObject({ pmid: '123' })
  expect(id('https://pmc.ncbi.nlm.nih.gov/articles/PMC42/')).toMatchObject({ pmcid: 'PMC42' })
  expect(id('https://doi.org/10.9999/Meadow')).toMatchObject({ doi: '10.9999/meadow' })
  expect(id('https://publisher.example/doi/full/10.9999/meadow?x=1')).toMatchObject({ doi: '10.9999/meadow' })
  expect(id('https://publisher.example/doi/10.9999/meadow/full')).toMatchObject({ doi: '10.9999/meadow' })
  expect(id('https://example.org/article')).toBeNull()
})

it('keeps a plain page for review without fetching it, and keeps it once', async () => {
  const fetcher = vi.fn() as unknown as typeof fetch
  expect(await save('https://example.org/reports/alpine#top', fetcher)).toEqual({ status: 'saved', title: 'example.org/reports/alpine' })
  expect(fetcher).not.toHaveBeenCalled()
  expect(await waiting()).toMatchObject([{ kind: 'link', url: 'https://example.org/reports/alpine', abstract: null }])
  expect((await save('https://example.org/reports/alpine')).status).toBe('waiting')
  expect(await waiting()).toHaveLength(1)
  expect((await readdir(root)).sort()).toEqual(['ingestion', 'library'])
})

it('brings back a link the person rejected earlier', async () => {
  await save('https://example.org/a')
  await changeDiscovery(root, { key: (await waiting())[0].key, action: 'reject' })
  expect(await waiting()).toEqual([])
  expect((await save('https://example.org/a')).status).toBe('saved')
  expect(await waiting()).toHaveLength(1)
})

it('uses the exact Europe PMC record and still saves when the lookup fails', async () => {
  const record = (doi: string) => vi.fn(async () => Response.json({ hitCount: 1, resultList: { result: [{
    id: '9', source: 'MED', pmid: '9', doi, title: 'Alpine timing', abstractText: 'Plots flowered early.', firstPublicationDate: '2026-01-02',
  }] } })) as unknown as typeof fetch
  expect(await save('10.9999/meadow', record('10.9999/meadow'))).toEqual({ status: 'saved', title: 'Alpine timing' })
  expect((await waiting())[0]).toMatchObject({ abstract: 'Plots flowered early.', source: 'Europe PMC' })
  expect((await save('https://doi.org/10.9999/other', record('10.9999/meadow'))).title).toBe('DOI 10.9999/other')
  expect((await save('https://doi.org/10.9999/offline')).title).toBe('DOI 10.9999/offline')
})

it('refuses patient data and unsafe addresses without keeping them', async () => {
  for (const url of ['', 'magnet:?xt=urn:btih:' + 'a'.repeat(40), 'file:///etc/passwd', 'javascript:alert(1)', 'https://me:pw@example.org/', 'https://example.org/a?token=x'])
    await expect(save(url), url).rejects.toThrow('web address')
  await expect(save('https://example.org/Hospital%20number:%20AB1234')).rejects.toThrow('patient data')
  await expect(readdir(path.join(root, 'ingestion'))).rejects.toThrow()
})
