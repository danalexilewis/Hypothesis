import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { studyDocument } from './document'
import { parseFrontmatter } from './frontmatter'
import { ensureIndex } from './library'
import { sha256, studyPdfPath } from './paths'
import { minimalPdf } from './pdf-fixture'
import { qmdUpdate } from './qmd'
import { changeAccess } from './reference-access'
import { readReferenceGraph } from './reference-graph'
import { RemotePapers } from './remote-pdf'
import { researchPdfHandler } from './research-pdf'
import { prepareSharedMarkdown, screenSharedMarkdown } from './shared-markdown'
import { loadIndexStatus, loadManifest, saveManifest } from './store'

const doi = '10.9999/field-study'
const copy = { doi, provider: 'unpaywall', host: 'eprints.whiterose.ac.uk', version: 'accepted', license: 'cc-by', landing: 'https://example.org/?key=SECRET' } as const
const passage = 'This synthetic field study measures sunlight over many seasons in a forest.'
const bytes = minimalPdf([passage], 'Field study')
let root: string
let handle: ReturnType<typeof researchPdfHandler>

vi.mock('./qmd', () => ({ qmdAvailable: async () => true, qmdUpdate: vi.fn() }))
vi.mock('./pdfbin', async importOriginal => ({
  ...await importOriginal<typeof import('./pdfbin')>(),
  runLayout: async () => ({ tool: 'pymupdf', version: 'test', title: 'Field study', regions: [{ kind: 'body', page: 1, text: passage }] }),
}))

beforeEach(async () => {
  vi.clearAllMocks()
  root = await mkdtemp(path.join(tmpdir(), 'desktop-pdf-'))
  vi.stubEnv('HYPOTHESIS_STATE_DIR', root)
  vi.stubEnv('HYPOTHESIS_SKIP_INDEX', '0')
  const text = 'Earlier study [1].\nReferences\n[1] Vale. doi:' + doi
  const sourceSha256 = sha256(text)
  const markdownPath = path.join(root, 'earlier.md')
  const meta = { id: 'earlier', title: 'Earlier study', pdfPath: 'earlier.pdf', method: 'poppler' }
  const { markdown } = studyDocument({ ...meta, fileName: meta.pdfPath, sourceSha: sourceSha256, bytes: text.length, pages: [{ number: 1, text }], poppler: null, previous: undefined, now: '' })
  await writeFile(markdownPath, markdown)
  await saveManifest(root, { version: 1, documents: { earlier: { ...meta, markdownPath, sourceSha256, updatedAt: '', version: 1 } } })
  handle = researchPdfHandler(root)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

it('requires local identifiers, screens provenance and refuses unsafe bytes before storage', async () => {
  await changeAccess(root, { action: 'save', workId: 'doi:' + doi })
  const retryPath = path.join(root, 'library/reference-access.json')
  const before = await readFile(retryPath, 'utf8')
  expect(await handle({ action: 'validate', doi })).toEqual({ status: 'valid' })
  for (const fields of [{ doi: '10.9999/mrn-ABC123' }, { doi, pmid: '12' }, { doi: '10.9999/other' }, {}]) {
    expect((await handle({ action: 'validate', ...fields })).status).toBe('error')
  }
  for (const fields of [{ host: 'user@example.org' }, { license: 'SECRET' }, { doi: '10.9999/other' }]) {
    expect((await handle({ action: 'preview', bytes, copy: { ...copy, ...fields } })).status).toBe('error')
  }
  const refused = await handle({ action: 'preview', bytes: minimalPdf([passage, 'MRN ABC123']), copy })
  expect(refused.status).toBe('refused')
  expect(JSON.stringify(refused)).not.toContain('ABC123')
  const preview = await handle({ action: 'preview', bytes, copy })
  if (preview.status !== 'ready') throw Error('Expected preview')
  expect(await handle({ action: 'discard', token: preview.token })).toEqual({ status: 'discarded' })
  expect((await handle({ action: 'approve', token: preview.token })).status).toBe('expired')
  expect(await readFile(retryPath, 'utf8')).toBe(before)
  expect((await readdir(root)).sort()).toEqual(['earlier.md', 'library'])
  expect(qmdUpdate).not.toHaveBeenCalled()
})

it('expires capabilities and rejects approval after the local work disappears', async () => {
  const preview = await handle({ action: 'preview', bytes, copy })
  if (preview.status !== 'ready') throw Error('Expected preview')
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60_000)
  try { expect((await handle({ action: 'approve', token: preview.token })).status).toBe('expired') }
  finally { clock.mockRestore() }
  const fresh = await handle({ action: 'preview', bytes, copy })
  if (fresh.status !== 'ready') throw Error('Expected preview')
  await saveManifest(root, { version: 1, documents: {} })
  expect((await handle({ action: 'approve', token: fresh.token })).status).toBe('error')
  expect(await readdir(root)).not.toContain('Papers')
  expect(qmdUpdate).not.toHaveBeenCalled()
})

it('detects changed bytes between screening and approval', async () => {
  let retained: Buffer
  const papers = new RemotePapers(fetch, async input => {
    retained = input
    return { status: 'ready', title: null, abstract: null, pages: 1, sparsePages: [] }
  })
  const preview = await papers.previewBytes(bytes, undefined)
  if (preview.status !== 'ready') throw Error('Expected preview')
  retained![0] = 0
  const ingest = vi.fn()
  expect((await papers.approve(preview.token, ingest)).status).toBe('changed')
  expect(ingest).not.toHaveBeenCalled()
})

it('imports one copy, preserves the work, projects legacy sharing fields and retries failed indexing', async () => {
  vi.mocked(qmdUpdate).mockRejectedValueOnce(new Error('offline'))
  async function approve() {
    const preview = await handle({ action: 'preview', bytes, copy })
    if (preview.status !== 'ready') throw Error('Expected preview')
    const request = { action: 'approve', token: preview.token } as const
    const approved = await handle(request)
    if (approved.status !== 'approved') throw Error('Expected approval')
    expect((await handle(request)).status).toBe('expired')
    return approved.result
  }
  await changeAccess(root, { action: 'save', workId: 'doi:' + doi })
  const first = await approve()
  expect(JSON.parse(await readFile(path.join(root, 'library/reference-access.json'), 'utf8')).items).toEqual([])
  expect(first.decision).toBe('study')
  expect((await loadIndexStatus(root)).ok).toBe(false)
  expect((await ensureIndex(root)).status.ok).toBe(true)
  expect(qmdUpdate).toHaveBeenCalledTimes(2)
  expect(await approve()).toMatchObject({ id: first.id, decision: 'unchanged' })
  const doc = (await loadManifest(root)).documents[first.id]
  expect(doc.pdfPath).toBe(studyPdfPath(root, first.id))
  expect(sha256(await readFile(doc.pdfPath))).toBe(sha256(bytes))
  const raw = await readFile(doc.markdownPath, 'utf8')
  const url = 'https://doi.org/' + doi
  const otherVersion = await handle({ action: 'preview', bytes, copy: { ...copy, version: 'submitted' } })
  if (otherVersion.status !== 'ready') throw Error('Expected preview')
  expect((await handle({ action: 'approve', token: otherVersion.token })).status).toBe('error')
  expect(await readFile(doc.markdownPath, 'utf8')).toBe(raw)
  expect(raw).not.toContain('SECRET')
  expect(parseFrontmatter(raw)?.data.citation).toEqual({ url, doi, source: copy.host, version: copy.version, provider: copy.provider, license: copy.license, retrievedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  expect((await readReferenceGraph(root)).works.find(work => work.doi === doi)?.sourceIds).toEqual([first.id])
  const shared = await prepareSharedMarkdown(root, 'paper', first.id)
  expect(screenSharedMarkdown(shared.bytes).citation).toEqual({ url, source: copy.host })
})
