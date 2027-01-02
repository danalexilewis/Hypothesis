import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { changeDiscovery, readDiscoveries } from './discoveries'
import { MAX_WAITING, suggestAbstracts } from './suggestions'

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'suggestions-')) })
afterEach(() => rm(root, { recursive: true, force: true }))

const paper = (n: number) => ({ title: `Paper ${n}`, abstract: 'Published words.', pmid: String(n) })
const suggest = async (...items: object[]) => (await suggestAbstracts(root, { items })).results.map((item) => item.status)

it('stages an abstract as an unverified finding with no citation source or date', async () => {
  await suggest({ ...paper(1), journal: 'A journal', published: '2026', reason: 'It tests the question.' })
  const { items, latest } = await readDiscoveries(root)
  expect(items).toMatchObject([{
    kind: 'agent', title: 'Paper 1', abstract: 'Published words.', url: 'https://pubmed.ncbi.nlm.nih.gov/1/',
    publishedAt: null, summary: 'A journal · 2026 · Why: It tests the question.',
  }])
  expect(items[0].source).toBeUndefined()
  expect(latest).toBeNull()
  expect((await readdir(root)).sort()).toEqual(['ingestion', 'library'])
})

it('does not bring back a finding the person has dealt with', async () => {
  expect(await suggest(paper(1), paper(1))).toEqual(['waiting for review', 'already known'])
  const [{ key }] = (await readDiscoveries(root)).items
  await changeDiscovery(root, { key, action: 'reject' })
  expect(await suggest(paper(1))).toEqual(['already known'])
  expect((await readDiscoveries(root)).items).toEqual([])
})

it('refuses patient data and unsafe addresses without keeping them', async () => {
  const { results } = await suggestAbstracts(root, { items: [{ ...paper(1), abstract: 'Hospital number: AB1234' }] })
  expect(results).toMatchObject([{ status: 'refused', title: '' }])
  for (const url of ['http://example.org/a', 'magnet:?xt=urn:btih:' + 'a'.repeat(40), 'https://example.org/a?token=x', 'file:///etc/passwd'])
    expect(await suggest({ title: 'A', abstract: 'b', url })).toEqual(['refused'])
  await expect(readdir(path.join(root, 'ingestion'))).rejects.toThrow()
  await expect(suggestAbstracts(root, { items: [{ ...paper(1), note: 'write this' }] })).rejects.toThrow()
})

it('limits how many suggestions can wait', async () => {
  for (let n = 1; n <= MAX_WAITING; n += 10) await suggest(...Array.from({ length: 10 }, (_, i) => paper(n + i)))
  expect(await suggest(paper(900))).toEqual(['refused'])
  expect((await readDiscoveries(root)).items).toHaveLength(MAX_WAITING)
})
