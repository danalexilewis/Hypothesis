import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFrontmatter } from './frontmatter'
import { importPdf } from './import'
import type { LayoutDocument } from './layout'
import { minimalPdf } from './pdf-fixture'
import { emptyManifest } from './store'
import { locateQuote } from './highlight'
import { appendix } from './projects'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  delete process.env.HYPOTHESIS_ROOT
})

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-'))
  roots.push(root)
  return root
}

function layoutOf(text: string): (file: string, figureDir: string) => Promise<LayoutDocument> {
  return async () => ({
    tool: 'pymupdf',
    version: '2.3',
    title: text.split('.')[0] ?? text,
    regions: [{ kind: 'body', page: 1, text }],
  })
}

describe('importPdf', () => {
  it('assembles the same markdown twice and does not rewrite a matching PDF', async () => {
    const root = await tempRoot()
    const pdf = path.join(root, 'thyroid.pdf')
    const text = 'Thyroid storm review. The gland secretes T4. doi:10.1210/jc.2016-2573 and [[graves-orbitopathy]].'
    await writeFile(pdf, minimalPdf([text]))
    const manifest = emptyManifest()
    const first = await importPdf({
      root,
      pdfPath: pdf,
      manifest,
      now: '2026-12-27T00:00:00.000Z',
      layout: layoutOf(text),
    })
    expect(first.receipt.decision).toBe('study')
    expect(first.wrote).toBe(true)
    const markdown = await readFile(first.document!.markdownPath, 'utf8')
    expect(markdown).toContain('T4')
    expect(markdown).toContain('## Page 1')
    expect(markdown).toContain('pymupdf-layout')
    const body = markdown.split('\n---\n').at(-1) ?? ''
    expect(body).not.toContain('2026-12-27')
    const second = await importPdf({
      root,
      pdfPath: pdf,
      manifest: { version: 1, documents: { [first.document!.id]: first.document! } },
      now: '2026-12-28T00:00:00.000Z',
      layout: async () => {
        throw new Error('layout should not run')
      },
    })
    expect(second.receipt.decision).toBe('unchanged')
    expect(second.wrote).toBe(false)
    expect(await readFile(first.document!.markdownPath, 'utf8')).toBe(markdown)
  })

  it('bumps the version and keeps a manual link when the PDF bytes change', async () => {
    const root = await tempRoot()
    const pdf = path.join(root, 'thyroid.pdf')
    await writeFile(pdf, minimalPdf(['Thyroid hormone action in adults with enough words for a study page.']))
    const manifest = emptyManifest()
    const sentence = 'Thyroid hormone action in adults with enough words for a study page.'
    const first = await importPdf({
      root,
      pdfPath: pdf,
      manifest,
      now: '2026-12-27T00:00:00.000Z',
      layout: layoutOf(sentence),
    })
    const original = await readFile(first.document!.markdownPath, 'utf8')
    const parsed = parseFrontmatter(original)!
    const links = Array.isArray(parsed.data.links) ? parsed.data.links : []
    links.push({ target: 'graves-orbitopathy', kind: 'see-also', origin: 'manual' })
    parsed.data.links = links
    const yaml = (await import('yaml')).stringify(parsed.data, { lineWidth: 0, sortMapEntries: true }).trimEnd()
    await writeFile(first.document!.markdownPath, `---\n${yaml}\n---\n\n${parsed.body.trim()}\n`)
    const revised = 'Thyroid hormone action revised with enough words for a study page indeed.'
    await writeFile(pdf, minimalPdf([revised]))
    const second = await importPdf({
      root,
      pdfPath: pdf,
      manifest: { version: 1, documents: { [first.document!.id]: first.document! } },
      now: '2026-12-28T00:00:00.000Z',
      layout: layoutOf(revised),
    })
    expect(second.document?.version).toBe(2)
    const next = parseFrontmatter(await readFile(second.document!.markdownPath, 'utf8'))!
    const manual = (next.data.links as { origin: string; target: string }[]).find((link) => link.origin === 'manual')
    expect(manual?.target).toBe('graves-orbitopathy')
    expect(next.body).toContain('revised')
  })

  it('refuses a clinic letter without writing markdown', async () => {
    const root = await tempRoot()
    const pdf = path.join(root, 'letter.pdf')
    await writeFile(
      pdf,
      minimalPdf(['Clinic letter', 'NHS number: 000 000 0000', 'Date of birth: [redacted]', 'Patient Test Fixture']),
    )
    const result = await importPdf({
      root,
      pdfPath: pdf,
      manifest: emptyManifest(),
      now: '2026-12-27T00:00:00.000Z',
      layout: async () => {
        throw new Error('layout should not run')
      },
    })
    expect(result.receipt.decision).toBe('refused')
    expect(result.receipt).toMatchObject({ pdfPath: '[withheld]', id: null, title: null })
    expect(result.wrote).toBe(false)
    expect(result.document).toBeNull()
    await expect(readFile(path.join(root, 'content', 'references', 'letter.md'), 'utf8')).rejects.toThrow()
  })

  it.each(['pdftotext-pages', 'pymupdf-layout'])('upgrades an older %s study once and keeps a manual link', async method => {
    const root = await tempRoot()
    const pdf = path.join(root, 'thyroid.pdf')
    const text = 'Thyroid hormone action in adults with enough words for a study page.'
    await writeFile(pdf, minimalPdf([text]))
    const first = await importPdf({
      root,
      pdfPath: pdf,
      manifest: emptyManifest(),
      now: '2026-12-27T00:00:00.000Z',
      layout: layoutOf(text),
    })
    const original = parseFrontmatter(await readFile(first.document!.markdownPath, 'utf8'))!
    const links = Array.isArray(original.data.links) ? original.data.links : []
    links.push({ target: 'graves-orbitopathy', kind: 'see-also', origin: 'manual' })
    original.data.links = links
    const yaml = (await import('yaml')).stringify(original.data, { lineWidth: 0, sortMapEntries: true }).trimEnd()
    await writeFile(first.document!.markdownPath, `---\n${yaml}\n---\n\n${original.body.trim()}\n`)
    const stale = { ...first.document!, method, assemblyRevision: undefined }
    const second = await importPdf({
      root,
      pdfPath: pdf,
      manifest: { version: 1, documents: { [stale.id]: stale } },
      now: '2026-12-28T00:00:00.000Z',
      layout: layoutOf(text),
    })
    expect(second.document?.version).toBe(2)
    expect(second.document?.method).toBe('pymupdf-layout')
    const next = parseFrontmatter(await readFile(second.document!.markdownPath, 'utf8'))!
    const manual = (next.data.links as { origin: string; target: string }[]).find((link) => link.origin === 'manual')
    expect(manual?.target).toBe('graves-orbitopathy')
    const again = await importPdf({
      root,
      pdfPath: pdf,
      manifest: { version: 1, documents: { [second.document!.id]: second.document! } },
      now: '2026-12-29T00:00:00.000Z',
      layout: async () => {
        throw new Error('layout should not run')
      },
    })
    expect(again.receipt.decision).toBe('unchanged')
    expect(again.wrote).toBe(false)
  })

  it('refuses an encrypted scan with a clinical title before adding it to the repair queue', async () => {
    const root = await tempRoot()
    const pdfPath = path.join(root, 'sensitive.pdf')
    await writeFile(pdfPath, minimalPdf([]))
    const result = await importPdf({
      root, pdfPath, manifest: emptyManifest(), now: new Date().toISOString(),
      info: async () => ({ title: 'Clinic letter', pages: 1, encrypted: true }),
      extract: async () => '',
    })
    expect(result.receipt).toMatchObject({ decision: 'refused', pdfPath: '[withheld]', title: null, id: null })
    expect(result.failure).toBeNull()
  })

  it('writes nothing when the layout tool fails', async () => {
    const root = await tempRoot()
    const pdf = path.join(root, 'thyroid.pdf')
    const text = 'Thyroid hormone action in adults with enough words for a study page.'
    await writeFile(pdf, minimalPdf([text]))
    const result = await importPdf({
      root,
      pdfPath: pdf,
      manifest: emptyManifest(),
      now: '2026-12-27T00:00:00.000Z',
      layout: async () => {
        throw new Error('The layout tool is not installed. Nothing was written.')
      },
    })
    expect(result.receipt.decision).toBe('error')
    expect(result.wrote).toBe(false)
    expect(result.failure?.reason).toBe('extractor_failed')
    await expect(readFile(path.join(root, 'content', 'references', 'thyroid.md'), 'utf8')).rejects.toThrow()
  })
})

describe('quotes', () => {
  it('marks an exact quote and fails closed when the words differ', () => {
    const page = 'TSH above 10 mIU/L is the usual threshold in adults.'
    const found = locateQuote(page, {
      type: 'TextQuoteSelector',
      exact: 'TSH above 10 mIU/L is the usual threshold',
      prefix: '',
      suffix: ' in adults.',
    })
    expect(found.found).toBe(true)
    expect(found.match).toBe('TSH above 10 mIU/L is the usual threshold')
    const missed = locateQuote(page, {
      type: 'TextQuoteSelector',
      exact: 'TSH above 10 is typical',
      prefix: '',
      suffix: '',
    })
    expect(missed.found).toBe(false)
  })

  it('lists a consulted reference in the appendix even without a quote', () => {
    const entries = appendix(
      {
        quotes: [],
        hits: [
          {
            referenceId: 'thyroid/ata',
            title: 'ATA',
            snippet: 'threshold',
            page: 4,
            at: '2026-12-27T00:00:00.000Z',
          },
        ],
      },
      new Map([['thyroid/ata', { title: 'ATA guidelines', sha256: 'abc', pdf: '/papers/ata.pdf' }]]),
    )
    expect(entries).toHaveLength(1)
    expect(entries[0].consulted).toBe(true)
    expect(entries[0].sha256).toBe('abc')
  })
})
