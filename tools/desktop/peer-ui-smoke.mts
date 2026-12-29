// Exercise a real authenticated peer exchange through the Electron review UI.
import { _electron } from 'playwright'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { PrivatePeer } from '../../src/core/peer'
import { minimalPdf } from '../../src/core/pdf-fixture'
import { importPdf } from '../../src/core/import'
import { listNotes, saveNote } from '../../src/core/notes'
import { prepareSharedMarkdown, screenSharedMarkdown } from '../../src/core/shared-markdown'
import { emptyManifest, loadManifest, saveManifest } from '../../src/core/store'

const require = createRequire(import.meta.url)
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-peer-ui-'))
const senderRoot = await mkdtemp(path.join(tmpdir(), 'hypothesis-peer-sender-'))
const sender = new PrivatePeer(senderRoot)
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
try {
  const env = { ...process.env, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath }
  delete env.ELECTRON_RUN_AS_NODE
  const packaged = process.env.HYPOTHESIS_PEER_APP
  if (packaged) { delete env.HYPOTHESIS_DESKTOP_DEV; delete env.HYPOTHESIS_DEV_NODE }
  app = await _electron.launch({ executablePath: packaged || require('electron'), args: packaged ? [] : [path.resolve('tools/desktop/main.cjs')], env })
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) as never })
  const page = await app.firstWindow()
  const rendererErrors: string[] = []
  page.on('pageerror', error => rendererErrors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') rendererErrors.push(message.text()) })
  page.setDefaultTimeout(30_000)
  try { await page.getByRole('button', { name: 'Dismiss guide' }).click() }
  catch (error) { throw new Error(`Could not open the first-use guide; title: ${await page.title()}; page text: ${(await page.locator('body').innerText()).slice(0, 1000)}; renderer errors: ${JSON.stringify(rendererErrors)}`, { cause: error }) }
  const call = (body: object) => page.evaluate(async body => {
    const response = await fetch('/hypothesis/api/peers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.message)
    return result
  }, body)
  const receiverIdentity = await call({ action: 'identity' }) as { certificate: string }
  const senderIdentity = await sender.createIdentity()
  const receiver = await call({ action: 'start', host: '127.0.0.1', port: 0, allowedCertificates: [senderIdentity.certificate] }) as { address: { port: number } }
  await sender.start('127.0.0.1', 0, [receiverIdentity.certificate])
  const text = 'A synthetic shared study describes a careful research comparison with reproducible observations.'
  const pdf = path.join(senderRoot, 'paper.pdf')
  await writeFile(pdf, minimalPdf([text]))
  const imported = await importPdf({ root: senderRoot, pdfPath: pdf, manifest: emptyManifest(), now: new Date().toISOString(), approvedTitle: 'Synthetic peer finding', approvedCitation: { url: 'https://example.org/private-paper', source: 'Private Journal', publishedAt: '2021-02-03' }, layout: async () => ({ tool: 'pymupdf', version: 'test', title: 'Synthetic', regions: [{ kind: 'body', page: 1, text }] }) })
  assert(imported.document)
  await saveManifest(senderRoot, { version: 1, documents: { [imported.document.id]: imported.document } })
  const expectedPaper = screenSharedMarkdown((await prepareSharedMarkdown(senderRoot, 'paper', imported.document.id)).bytes)
  // Removing the source PDF proves the selected Markdown is sufficient for transfer.
  await rm(pdf)
  const root = path.join(home, 'Hypothesis Library')
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Sharing', exact: true }).click()
  await sender.send('127.0.0.1', receiver.address.port, receiverIdentity.certificate, 'paper', imported.document.id)
  await page.getByRole('button', { name: 'Preview item' }).click({ timeout: 30_000 })
  const paperReview = page.locator('article').filter({ hasText: 'Review incoming paper' })
  await paperReview.getByText('Synthetic peer finding', { exact: true }).waitFor()
  assert.equal(await paperReview.locator('pre').textContent(), expectedPaper.body)
  const claims = paperReview.getByLabel('Unverified source claims')
  assert(expectedPaper.sourceSha256 && expectedPaper.citation)
  for (const value of [expectedPaper.sourceSha256, expectedPaper.citation.url, expectedPaper.citation.source, expectedPaper.citation.publishedAt]) if (value) await claims.getByText(value, { exact: true }).waitFor()
  assert.equal(await claims.locator('a').count(), 0)
  assert.equal(Object.keys((await loadManifest(root)).documents).length, 0)
  await paperReview.getByRole('button', { name: 'Approve and add' }).click()
  await page.getByText('Item added to your library.', { exact: false }).waitFor({ timeout: 120_000 })
  const manifest = await loadManifest(root)
  const savedPaper = Object.values(manifest.documents).find(item => item.title === 'Synthetic peer finding')
  assert(savedPaper)
  assert.equal(savedPaper.pdfPath, '')
  assert((await readFile(savedPaper.markdownPath, 'utf8')).includes(expectedPaper.body.trim()))

  const note = await saveNote(senderRoot, { title: 'Synthetic peer note', body: 'A shared observation for the next review.\n\nA second paragraph to review in full.' })
  const expectedNote = screenSharedMarkdown((await prepareSharedMarkdown(senderRoot, 'note', note.id)).bytes)
  await sender.send('127.0.0.1', receiver.address.port, receiverIdentity.certificate, 'note', note.id)
  await page.getByRole('button', { name: 'Preview item' }).click({ timeout: 30_000 })
  const noteReview = page.locator('article').filter({ hasText: 'Review incoming note' })
  await noteReview.getByText('Synthetic peer note', { exact: true }).waitFor()
  assert.equal(await noteReview.locator('pre').textContent(), expectedNote.body)
  assert.equal((await listNotes(root)).length, 0)
  await noteReview.getByRole('button', { name: 'Approve and add' }).click()
  await page.getByText('Item added to your library.', { exact: false }).waitFor({ timeout: 120_000 })
  const savedNotes = await listNotes(root)
  assert.equal(savedNotes.length, 1)
  assert.equal(savedNotes[0].title, note.title)
  assert((await readFile(path.join(root, 'content/notes', `${savedNotes[0].id}.md`), 'utf8')).includes('A second paragraph to review in full.'))
  async function pdfsIn(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
    const paths = await Promise.all(entries.map(entry => entry.isDirectory() ? pdfsIn(path.join(directory, entry.name)) : entry.name.toLowerCase().endsWith('.pdf') ? [path.join(directory, entry.name)] : []))
    return paths.flat()
  }
  assert.deepEqual(await pdfsIn(root), [])
  await call({ action: 'stop' })
  console.log('PASS: authenticated peer paper and note Markdown transfer, complete preview, approval and no PDF storage')
} finally {
  sender.stop()
  if (app) await app.close()
  await Promise.all([rm(home, { recursive: true, force: true }), rm(senderRoot, { recursive: true, force: true })])
}
