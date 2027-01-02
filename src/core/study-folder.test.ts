import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { importPdf } from './import'
import type { LayoutDocument } from './layout'
import { findDois, lookupPaper, ownDois } from './paper-details'
import { paperName } from './paper-name'
import { readRecord } from './paper-record'
import { sha256, studyDir, studyMarkdownPath, studyPdfPath } from './paths'
import { minimalPdf } from './pdf-fixture'
import { emptyManifest } from './store'

const text = 'Thyroid hormone action in adults with enough words to count as a study page.'
const bytes = minimalPdf([text])
const layout = async (): Promise<LayoutDocument> => ({ tool: 'pymupdf', version: '2.3', title: null, regions: [{ kind: 'body', page: 1, text }] })
const now = '2027-01-02T00:00:00.000Z'
const exists = (file: string) => stat(file).then(() => true, () => false)
let root: string

beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'hypothesis-folder-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

const title = 'Thyroid hormone action in adults'
const crossref = (async () => Response.json({ message: {
  title: [title], author: [{ given: 'Ana', family: 'Müller', ORCID: 'https://orcid.org/0000-0002-1825-0097' }],
  'container-title': ['Journal of Tests'], published: { 'date-parts': [[2025, 3, 4]] },
} })) as typeof fetch
const lookup = () => lookupPaper(['10.1234/abc'], text, crossref)

async function importOne(file: string, extra: Partial<Parameters<typeof importPdf>[0]> = {}) {
  const manifest = emptyManifest()
  await writeFile(file, bytes)
  const result = await importPdf({ root, pdfPath: file, manifest, now, layout, lookup, ...extra })
  manifest.documents[result.document!.id] = result.document!
  return { manifest, document: result.document!, receipt: result.receipt }
}

describe('study folders', () => {
  it('names the folder and files from the paper and records its details', async () => {
    const source = path.join(root, 'download.pdf')
    const { manifest, document, receipt } = await importOne(source)
    const name = '2025-muller-thyroid-hormone-action-in-adults'
    expect([document.id, receipt.id]).toEqual([name, name])
    expect(document.markdownPath).toBe(path.join(studyDir(root, name), `${name}.md`))
    expect(document.pdfPath).toBe(path.join(studyDir(root, name), `${name}.pdf`))
    expect(document.importedFrom).toBe(source)
    const record = (await readRecord(root, name))!
    expect(record).toMatchObject({ title, doi: '10.1234/abc', published: '2025-03-04', authors: [{ family: 'Müller', orcid: '0000-0002-1825-0097' }] })
    expect(record.files.map(file => file.path)).toEqual([`${name}.md`, 'README.txt'])
    for (const file of record.files) expect(sha256(await readFile(path.join(studyDir(root, name), file.path)))).toBe(file.sha256)
    expect(await readFile(path.join(studyDir(root, name), 'README.txt'), 'utf8')).toContain('Ana Müller')
    expect(JSON.stringify(record)).not.toContain(root)

    await rm(document.pdfPath)
    const again = await importPdf({ root, pdfPath: source, manifest, now, layout, lookup })
    expect(again.receipt.decision).toBe('unchanged')
    expect(await exists(document.pdfPath)).toBe(true)
  })

  it('prefers typed corrections, and numbers a name already in use', async () => {
    const first = await importOne(path.join(root, 'a.pdf'), { approvedAuthor: 'Jones', approvedPublished: '2024' })
    expect(first.document.id).toBe('2024-jones-thyroid-hormone-action-in-adults')
    expect((await readRecord(root, first.document.id))!.authors).toEqual([{ family: 'Jones' }])
    const second = await importOne(path.join(root, 'b.pdf'), { approvedAuthor: 'Jones', approvedPublished: '2024' })
    expect(second.document.id).toBe('2024-jones-thyroid-hormone-action-in-adults-2')
    expect(second.document.markdownPath).toBe(studyMarkdownPath(root, second.document.id))
    expect(second.document.pdfPath).toBe(studyPdfPath(root, second.document.id))
  })

  it('says so when the author and date are unknown', async () => {
    const { document } = await importOne(path.join(root, 'thyroid.pdf'), { lookup: async () => null })
    expect(document.id).toBe('undated-unknown-thyroid')
  })

  it('ignores a DOI record for some other paper', async () => {
    expect(await lookupPaper(['10.1234/abc'], 'An unrelated page of text about something else.', crossref)).toBeNull()
    expect(findDois('see (https://doi.org/10.1002/(SICI)1097-4679). and 10.1234/ABC.')).toEqual(['10.1002/(sici)1097-4679', '10.1234/abc'])
    expect(findDois('https://doi.org/10.18773/ austprescr.2025.010')[0]).toBe('10.18773/austprescr.2025.010')
    expect(findDois('doi.org/10.4102/phcfm. v17i1.5043')[0]).toBe('10.4102/phcfm.v17i1.5043')
    expect(ownDois('', 'doi:10.1234/own\nReferences\n[1] doi:10.1234/other')).toEqual(['10.1234/own'])
    expect(paperName({ title: 'Über die Schilddrüse', author: 'Øster', published: 'soon' })).toBe('undated-oster-uber-die-schilddruse')
  })
})
