import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { GET } from '../../app/pdfs/[...id]/route'
import { importPdf } from './import'
import { ingestPath } from './library'
import { minimalPdf } from './pdf-fixture'
import { emptyManifest, loadManifest, saveManifest } from './store'

let root = ''
afterEach(async () => { delete process.env.HYPOTHESIS_ROOT; if (root) await rm(root, { recursive: true, force: true }) })

it('keeps the accepted study but never serves a replacement refused PDF', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hypothesis-refusal-'))
  process.env.HYPOTHESIS_ROOT = root
  const pdf = path.join(root, 'paper.pdf')
  const text = 'A synthetic study contains sufficient text for classification and accurate preservation.'
  const original = minimalPdf([text])
  await writeFile(pdf, original)
  const imported = await importPdf({ root, pdfPath: pdf, manifest: emptyManifest(), now: '2026-12-27', layout: async () => ({ tool: 'pymupdf', version: 'test', title: 'Study', regions: [{ kind: 'body', page: 1, text }] }) })
  const doc = imported.document!
  await saveManifest(root, { version: 1, documents: { [doc.id]: doc } })
  const context = { params: Promise.resolve({ id: [doc.id] }) }
  expect((await GET(new Request('http://localhost'), context)).status).toBe(200)
  const markdown = await readFile(doc.markdownPath, 'utf8')
  await writeFile(pdf, minimalPdf(['Clinic letter MRN ABC123']))
  expect((await GET(new Request('http://localhost'), context)).status).toBe(409)
  const [receipt] = await ingestPath(root, pdf)
  expect(receipt.decision).toBe('refused')
  expect((await loadManifest(root)).documents[doc.id]).toEqual(doc)
  expect(await readFile(doc.markdownPath, 'utf8')).toBe(markdown)
  expect((await GET(new Request('http://localhost'), context)).status).toBe(409)
})
