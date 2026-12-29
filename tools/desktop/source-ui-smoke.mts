// Exercise the native local source chooser and approval flow in a disposable Electron profile.
import { _electron } from 'playwright'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { extractDocx } from '../../src/core/docx'
import assert from 'node:assert/strict'
import { loadManifest } from '../../src/core/store'
import { listNotes } from '../../src/core/notes'

const require = createRequire(import.meta.url)
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-source-ui-'))
const root = path.join(home, 'Hypothesis Library')
const fixture = path.join(home, 'synthetic.md')
const body = 'Synthetic local source introduces reproducible methods.\r\nThe later line describes zaffrewood observations for review.\r\n\r\nA second complete paragraph supports review.\r\n'
const bytes = Buffer.from(body)
await writeFile(fixture, bytes)
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
try {
  const env = { ...process.env, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath }
  delete env.ELECTRON_RUN_AS_NODE
  const packaged = process.env.HYPOTHESIS_SOURCE_APP
  if (packaged) { delete env.HYPOTHESIS_DESKTOP_DEV; delete env.HYPOTHESIS_DEV_NODE }
  app = await _electron.launch({ executablePath: packaged || require('electron'), args: packaged ? [] : [path.resolve('tools/desktop/main.cjs')], env })
  await app.evaluate(({ dialog, shell }, file) => {
    ;(globalThis as any).openedSources = []
    shell.openPath = async (file: string) => { (globalThis as any).openedSources.push(file); return '' }
    dialog.showMessageBox = async () => ({ response: 0 }) as never
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }) as never
  }, fixture)
  const page = await app.firstWindow()
  page.setDefaultTimeout(30_000)
  await page.getByRole('button', { name: 'Dismiss guide' }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Import', exact: true }).click()
  await page.getByRole('button', { name: 'Choose Markdown, text, or Word (.docx)' }).click()
  const review = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Review document' }) })
  await review.waitFor()
  assert.equal(await review.locator('pre').textContent(), body)
  assert.equal(Object.keys((await loadManifest(root)).documents).length, 0)
  await review.getByLabel('Title').fill('Synthetic local source')
  await review.getByRole('button', { name: 'Approve and add' }).click()
  await page.getByText('Document added to your library.', { exact: false }).waitFor({ timeout: 120_000 })
  const documents = Object.values((await loadManifest(root)).documents)
  assert.equal(documents.length, 1)
  const document = documents[0]
  assert(document.sourcePath)
  assert((await readFile(document.sourcePath)).equals(bytes))
  const download = await page.evaluate(async id => {
    const response = await fetch('/hypothesis/source-files/' + encodeURIComponent(id))
    return { status: response.status, disposition: response.headers.get('content-disposition'), bytes: Array.from(new Uint8Array(await response.arrayBuffer())) }
  }, document.id)
  assert.equal(download.status, 200)
  assert.match(download.disposition ?? '', /^attachment;/)
  assert(Buffer.from(download.bytes).equals(bytes), 'The browser fallback should serve the verified source bytes')
  const result = await page.evaluate(async () => (await fetch('/hypothesis/api/search?q=zaffrewood')).json()) as { hits?: { href: string }[] }
  assert(result.hits?.some(hit => hit.href === `/references/${document.id}`), 'QMD should find the source')
  await page.getByRole('link', { name: 'Open document' }).click()
  await page.getByText('The later line describes zaffrewood observations for review.', { exact: false }).first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open PDF' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'Open PDF' }).count(), 0)
  await page.getByRole('link', { name: 'Open verified copy' }).click()
  await page.getByText('Opened a verified copy. Edits will not update your library.').waitFor()
  const openedFiles = await app.evaluate(() => (globalThis as any).openedSources as string[])
  assert((await readFile(openedFiles[openedFiles.length - 1])).equals(bytes))

  const exact = 'zaffrewood observations'
  await page.locator('.reading [data-offset]').filter({ hasText: exact }).first().evaluate((element, text) => {
    const walker = window.document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      const index = node.textContent?.indexOf(text) ?? -1
      if (index < 0) continue
      const range = window.document.createRange(); range.setStart(node, index); range.setEnd(node, index + text.length)
      const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range)
      window.document.dispatchEvent(new Event('selectionchange'))
      return
    }
    throw new Error('Quote text not found')
  }, exact)
  await page.getByRole('button', { name: 'Save to notebook' }).click()
  await page.getByText(/Saved in/).waitFor()
  const notes = await listNotes(root)
  assert.equal(notes.length, 1)
  assert((await readFile(path.join(root, 'content/notes', `${notes[0].id}.md`), 'utf8')).includes(exact))
  const wordFile = path.join(home, 'synthetic.docx')
  const wordText = 'Synthetic Word document contains violetmarsh research observations.'
  execFileSync('python3', ['-c', `import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
 z.writestr('[Content_Types].xml', '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
 z.writestr('_rels/.rels', '<Relationships/>')
 z.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' + sys.argv[2] + '</w:t></w:r></w:p></w:body></w:document>')`, wordFile, wordText])
  const wordBytes = await readFile(wordFile)
  const expectedText = await extractDocx(wordBytes, () => true)
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }) as never }, wordFile)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Import', exact: true }).click()
  await page.getByRole('button', { name: 'Choose Markdown, text, or Word (.docx)' }).click()
  const wordReview = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Review document' }) })
  await wordReview.waitFor()
  assert.equal(await wordReview.locator('pre').textContent(), expectedText)
  assert.equal(Object.keys((await loadManifest(root)).documents).length, 1)
  await wordReview.getByLabel('Title').fill('Synthetic Word source')
  await wordReview.getByRole('button', { name: 'Approve and add' }).click()
  await page.getByText('Document added to your library.', { exact: false }).waitFor({ timeout: 120_000 })
  const wordDoc = Object.values((await loadManifest(root)).documents).find(doc => doc.title === 'Synthetic Word source')
  assert(wordDoc?.sourcePath)
  assert((await readFile(wordDoc.sourcePath)).equals(wordBytes))
  const wordResults = await page.evaluate(async () => (await fetch('/hypothesis/api/search?q=violetmarsh')).json()) as { hits?: { href: string }[] }
  assert(wordResults.hits?.some(hit => hit.href === `/references/${wordDoc.id}`))
  await page.getByRole('link', { name: 'Open document' }).click()
  await page.getByText(wordText, { exact: false }).first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'Open PDF' }).count(), 0)
  assert.equal(await page.getByRole('link', { name: 'Open PDF' }).count(), 0)
  await page.getByRole('link', { name: 'Open verified copy' }).click()
  await page.getByText('Opened a verified copy. Edits will not update your library.').waitFor()
  const openedWordFiles = await app.evaluate(() => (globalThis as any).openedSources as string[])
  assert((await readFile(openedWordFiles[openedWordFiles.length - 1])).equals(wordBytes))

  console.log('PASS: native Markdown and Word chooser → preview → approval → QMD → unpaged reader → exact quote')
} finally {
  if (app) await app.close()
  await rm(home, { recursive: true, force: true })
}
