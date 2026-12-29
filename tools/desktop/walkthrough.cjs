// Optional review capture. Install Playwright separately and point NODE_PATH at its node_modules.
const { execFileSync } = require('node:child_process')
const { _electron } = require('playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const out = path.resolve('library/pr-evidence')
fs.mkdirSync(out, { recursive: true })
const profile = fs.mkdtempSync(path.join(out, 'profile-'))
const frames = path.join(out, 'frames')
fs.mkdirSync(frames, { recursive: true })
const env = { ...process.env, HYPOTHESIS_TEST_HOME: profile }
delete env.ELECTRON_RUN_AS_NODE

async function record() {
  const bundle = path.resolve('library/desktop/Hypothesis-darwin-arm64/Hypothesis.app')
  const app = await _electron.launch({
    executablePath: path.join(bundle, 'Contents/MacOS/Hypothesis'),
    args: [],
    env,
    recordVideo: { dir: out, size: { width: 1220, height: 816 } },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const capture = async (name) => {
      await page.screenshot({ path: path.join(frames, name + '.png'), scale: 'css' })
      return { file: name + '.png' }
    }
    const nav = (name) => page.locator('.mast nav').getByText(name, { exact: true })
    const steps = []
    async function click(name, target, visible, action, consequence) {
      await target.waitFor()
      await target.scrollIntoViewIfNeeded()
      const box = await target.boundingBox()
      const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
      const before = await capture(name + '-action')
      await wait(1200)
      await page.mouse.click(point.x, point.y)
      await visible.waitFor()
      await wait(400)
      const after = await capture(name + '-result')
      steps.push({ action, consequence, before, point, after })
      await wait(1500)
    }
    const title = 'Literature review checklist'
    const text = 'Compare the methods and record the follow-up interval for each paper.'
    const heading = page.getByRole('heading', { name: title, exact: true })
    await page.locator('input[name=q]').waitFor()
    await capture('home')
    await wait(3000)
    await page.locator('header').getByText('Import sources').click()
    await page.getByRole('button', { name: 'Import Papers folder' }).waitFor()
    await page.getByRole('button', { name: 'Open Papers folder' }).waitFor()
    await capture('import')
    // Verify the preload bridge passes only the fixed inbox without opening a real Finder window.
    const expected = path.join(profile, 'Hypothesis Library', 'Papers')
    await app.evaluate(({ shell }) => {
      shell.openPath = async (folder) => {
        globalThis.openedFolder = folder
        return ''
      }
    })
    await page.getByRole('button', { name: 'Open Papers folder' }).click()
    await app.evaluate(async () => {
      for (let i = 0; i < 40 && !globalThis.openedFolder; i++) await new Promise((resolve) => setTimeout(resolve, 50))
    })
    assert.equal(await app.evaluate(() => globalThis.openedFolder), expected)
    await wait(2600)
    const newNote = page.getByRole('link', { name: 'New note', exact: true })
    await click('notes', nav('Notebook'), newNote, 'Open the notebook', 'Browse personal pages and highlights')
    await click('new-note', newNote, page.getByLabel('Note title'), 'New note', 'Start a notebook page')
    await page.getByLabel('Note title').pressSequentially(title, { delay: 64 })
    const field = page.getByRole('textbox', { name: 'Note', exact: true })
    await field.click()
    await page.getByLabel('Paragraph style').selectOption('2')
    await field.pressSequentially('Reading plan', { delay: 70 })
    await field.press('Enter')
    await field.pressSequentially(text, { delay: 43 })
    assert.equal(await page.locator('.note-details dd').first().innerText(), '13')
    await click(
      'save',
      page.getByRole('button', { name: 'Save note' }),
      heading,
      'Save the synthetic checklist',
      'The note opens and its Markdown file exists on disk',
    )
    const file = path.join(profile, 'Hypothesis Library/content/notes/literature-review-checklist.md')
    const markdown = fs.readFileSync(file, 'utf8')
    assert(markdown.includes(text))
    assert(markdown.includes('## Reading plan'))
    assert(markdown.includes('wordCount: 13'))
    await page.reload()
    await page.getByText(text, { exact: true }).waitFor()
    await wait(1400)
    await nav('Notebook').click()
    await page.locator('.note-list').getByRole('link', { name: title }).waitFor()
    await capture('notes-list')
    await wait(1500)
    await nav('Library').click()
    const search = page.locator('input[name=q]')
    await search.pressSequentially('checklist', { delay: 140 })
    const before = await capture('query')
    await wait(1300)
    await search.press('Enter')
    const result = page.locator('article a[href$="/notes/literature-review-checklist"]')
    await result.waitFor()
    assert((await result.innerText()).includes(title))
    assert((await result.innerText()).includes(text))
    const token = fs.readFileSync(path.join(profile, 'Profile/services/mcp-token'), 'utf8').trim()
    const response = await fetch('http://127.0.0.1:8787/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search', arguments: { q: 'checklist' } },
      }),
    })
    assert.equal(response.status, 200)
    const hits = JSON.parse((await response.json()).result.content[0].text).hits
    const href = await result.getAttribute('href')
    assert(hits.some((hit) => '/hypothesis' + hit.href === href))
    steps.push({
      action: 'Press Enter to search for checklist',
      consequence: 'qmd and the read-only MCP search return the same note',
      before,
      after: await capture('results'),
    })
    await wait(1800)
    await click(
      'reopen',
      result,
      heading,
      'Open the matching result',
      'The saved checklist is still readable after a reload',
    )
    await page.getByText(text, { exact: true }).waitFor()
    await wait(2400)
    fs.writeFileSync(
      path.join(frames, 'manifest.json'),
      JSON.stringify({ version: 1, title: 'Hypothesis desktop  /  Local notes and agent search', columns: 1, steps }),
    )
    console.log('Verified note persistence and authenticated MCP results')
    await page.keyboard.press('Meta+k')
    await page.getByPlaceholder('Search the library, or jump').waitFor()
    await capture('commander')
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await nav('To-dos').click()
    const task = page.getByLabel('To-do', { exact: true })
    await task.pressSequentially('Review @litera', { delay: 110 })
    await page.getByRole('option').filter({ hasText: title }).waitFor()
    await capture('mention')
    await wait(1400)
    await task.press('Enter')
    await wait(900)
    await page.getByRole('button', { name: 'Add to-do' }).click()
    await page.locator('.task a').waitFor()
    await capture('todos')
    await wait(1200)
    await page.locator('.task a').click()
    await page.locator('.connections .task').waitFor()
    await wait(1500)
    // Make a synthetic journal article in the disposable profile. Use the normal import gate.
    const passage = 'The study compared measurements at six and twelve weeks.'
    execFileSync(process.env.HYPOTHESIS_LAYOUT_PYTHON || path.resolve('tools/.venv/bin/python'), [
      '-c',
      `
import pymupdf,sys
doc=pymupdf.open()
doc.set_metadata({'title':'Follow-up intervals in a comparison study'})
page=doc.new_page()
page.insert_text((50,90),'We compared the same protocol over two follow-up periods.')
page.insert_text((50,145),sys.argv[2])
page.insert_text((50,205),'Each group followed the same schedule during the first six weeks.')
doc.save(sys.argv[1])
`,
      path.join(expected, 'follow-up.pdf'),
      passage,
    ])
    await page.locator('.mast .secondary').click()
    await page.getByRole('button', { name: 'Import Papers folder' }).click()
    await page.getByText('View library', { exact: true }).click()
    await page.locator('.paper-row').click()
    await page.getByText(passage, { exact: true }).click({ clickCount: 3 })
    await page.locator('.saver select').first().selectOption({ label: title })
    await capture('quote')
    await wait(1900)
    await page.getByRole('button', { name: 'Save to notebook' }).click()
    await page.getByRole('link', { name: 'Open note', exact: true }).click()
    await page.locator('.source-note').waitFor()
    await capture('notebook-quote')
    await wait(2200)
    await page.locator('.source-note a[href*="/references/"]').click()
    assert.equal(await page.locator('.annotation').innerText(), passage)
    await capture('reader')
    await wait(1800)
    await page.locator('.annotation').click()
    await page.locator('.connections .task input').click()
    await page.locator('.connections .task').waitFor({ state: 'hidden' })
    await nav('To-dos').click()
    await page.locator('.completed .task').waitFor()
    await wait(1700)
    await capture('completed')
    await nav('Menu').click()
    await capture('menu')
    await wait(1600)
    await nav('Searches').click()
    await page.getByRole('heading', { name: 'Registered searches' }).waitFor()
    await capture('searches')
    await nav('Menu').click()
    await nav('Help').click()
    await page.waitForURL('**/hypothesis/handbook')
    await page.getByRole('heading', { name: 'Keep a passage' }).waitFor()
    await wait(900)
    await capture('help')
    console.log('Verified linked to-dos, quote on an existing page and return to the exact passage')
  } finally {
    await app.close()
    fs.rmSync(profile, { force: true, recursive: true })
  }
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle])
  console.log('Verified the Mac signature after opening Help')
}
record().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
