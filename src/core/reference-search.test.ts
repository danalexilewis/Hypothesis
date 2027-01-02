import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { studyDocument } from './document'
import { sha256 } from './paths'
import { referenceLinks, searchReferences } from './reference-search'
import { emptyManifest, saveManifest } from './store'

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reference-search-'))
  const manifest = emptyManifest()
  for (const [id, text] of [
    ['first', 'First\nVisits came early [1].\nReferences\n[1] Vale. Alpine flowers. doi:10.9999/alpine'],
    ['second', 'Second\nSnow mattered [1]. Soil did too [2].\nReferences\n[1] Vale A. Blooming. doi:10.9999/alpine\n[2] Marsh. Soil. doi:10.9999/soil'],
  ]) {
    const markdownPath = path.join(root, id + '.md')
    const sourceSha256 = sha256(text)
    const pdfPath = path.join(root, id + '.pdf')
    const { markdown } = studyDocument({
      id, title: id, pdfPath, fileName: id + '.pdf', sourceSha: sourceSha256, bytes: text.length,
      pages: [{ number: 1, text }], method: 'poppler', poppler: null, previous: undefined, now: '',
    })
    await writeFile(markdownPath, markdown)
    manifest.documents[id] = { id, title: id, pdfPath, markdownPath, sourceSha256, method: 'poppler', updatedAt: '', version: 1 }
  }
  await saveManifest(root, manifest)
})
afterEach(() => rm(root, { recursive: true, force: true }))

it('finds works by any citing words or identifier, most cited first, and pages the results', async () => {
  const missing = await searchReferences(root, { missing: true, offset: 0, limit: 1 })
  expect(missing).toMatchObject({ total: 2, more: true, works: [{ doi: '10.9999/alpine', citedBy: 2, referenceIds: [] }] })
  for (const q of ['alpine FLOWERS', 'blooming', '10.9999/alpine'])
    expect((await searchReferences(root, { q, offset: 0, limit: 9 })).works.map((work) => work.doi)).toContain('10.9999/alpine')
  expect((await searchReferences(root, { q: 'glacier', offset: 0, limit: 9 })).total).toBe(0)
})

it('follows links both ways with the exact supporting sentence', async () => {
  const from = await referenceLinks(root, 'second', 0, 20)
  expect(from!.cites.items.map((item) => item.work.doi)).toEqual(['10.9999/alpine', '10.9999/soil'])
  const to = await referenceLinks(root, 'doi:10.9999/alpine', 0, 20)
  expect(to!.citedBy.items.map((item) => item.citedIn).sort()).toEqual(['first', 'second'])
  expect(to!.citedBy.items.flatMap((item) => item.mentions)).toContainEqual({ page: 1, marker: '[1]', passage: 'First\nVisits came early [1].' })
  expect(await referenceLinks(root, 'unknown', 0, 20)).toBeNull()
})
