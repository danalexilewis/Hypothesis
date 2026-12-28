// Run after npm run build. As in walkthrough.cjs, provide Playwright through NODE_PATH.
// Requires Poppler, qmd and the layout venv. All inputs and indexes are disposable.
const { chromium } = require('playwright-core')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { once } = require('node:events')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hypothesis-reader-'))
const inbox = path.join(root, 'Papers')
const exact = 'We defined the set point as the intersection of the two fitted curves.'
const python = process.env.HYPOTHESIS_LAYOUT_PYTHON || path.resolve('tools/.venv/bin/python')
async function run() {
  for (const dir of [
    'Papers',
    'library',
    'content/notes',
    'content/projects',
    'content/references',
    'content/handbook',
  ])
    fs.mkdirSync(path.join(root, dir), { recursive: true })
  Object.assign(process.env, {
    NODE_ENV: 'production',
    HYPOTHESIS_ROOT: root,
    HYPOTHESIS_INBOX: inbox,
    HYPOTHESIS_LAYOUT_DIR: path.resolve('tools'),
    HYPOTHESIS_LAYOUT_PYTHON: python,
    QMD_CONFIG_DIR: path.join(root, 'config'),
    XDG_CACHE_HOME: path.join(root, 'cache'),
    HYPOTHESIS_STATE_DIR: root,
  })
  delete process.env.XAI_API_KEY
  execFileSync(python, [
    '-c',
    `
import pymupdf,sys
from pathlib import Path
folder=Path(sys.argv[1])
for name in ['paper','scan','refusal']:
    doc=pymupdf.open()
    page=doc.new_page()
    if name=='paper':
        doc.set_metadata({'title':'The thyroid set point in a two-curve model'})
        for n in range(2):
            if n: page=doc.new_page()
            page.insert_text((50,85),'We plotted the two curves on a common scale to compare their positions.')
            if n: page.insert_text((50,150),sys.argv[2])
            page.insert_text((50,200),'The axes were fixed across all panels in the example.')
    if name=='refusal': page.insert_text((50,80),'Clinic letter')
    doc.save(folder/(name+'.pdf'))
`,
    inbox,
    exact,
  ])
  const app = require('next')({ dev: false, dir: process.cwd() })
  await app.prepare()
  const server = http.createServer(app.getRequestHandler())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let browser
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN })
    const page = await browser.newPage()
    page.setDefaultTimeout(8500)
    page.on('pageerror', (error) => console.error(error.message))
    const look = (text) => page.getByText(text, { exact: true })
    await page.goto('http://127.0.0.1:' + server.address().port + '/hypothesis')
    await page.locator('.mast .secondary').click()
    await look('Import Papers folder').click()
    await look('File refused').waitFor({ timeout: 60000 })
    await look('Scan held for review').waitFor()
    await look('View library').click()
    await page.locator('.paper-row').waitFor()
    assert.equal(await page.locator('.paper-row').count(), 1)
    await page.fill('[name=q]', 'set point')
    await page.locator('.find button').click()
    await look('Read page 2').click()
    await look(exact).click({ clickCount: 3 })
    await look('Use in a project draft').click()
    await page.getByLabel('Project name (required)').fill('Thyroid feedback review')
    await look('Save quote').click()
    await look('Open project').click()
    await page.locator('textarea').fill('How do the authors locate the set point?')
    await look('Insert quote and citation').click()
    await look('Save draft').click()
    await page.locator('.citation').waitFor()
    await page.reload()
    assert((await page.locator('.cited').innerText()).includes(exact))
    await page.locator('.citation').click()
    assert.equal(await page.locator('#page-2 mark').innerText(), exact)
    assert.equal(await page.locator('#page-1 mark').count(), 0)
    await page.locator('#page-2 mark').click({ clickCount: 3 })
    await page.getByLabel('Note title (optional)').fill('Curve comparisons')
    await page.getByLabel('Your thoughts (optional)').fill('## Follow-up\n\nCompare the **methods**.')
    await look('Save to notebook').click()
    await look('Open note').click()
    await page.locator('.source-note').waitFor()
    assert.equal(await page.locator('.source-note blockquote').innerText(), '“' + exact + '”')
    await page.locator('.prose strong').waitFor()
    await page.locator('.source-note a[href*="/references/"]').click()
    assert.equal(await page.locator('#page-2 .annotation').innerText(), exact)
    await page.locator('.annotation').click()
    await look('Edit note').click()
    const field = page.getByLabel('Note', { exact: true })
    await field.locator('strong').waitFor()
    await field.press('Control+End')
    await page.evaluate(() => {
      const r = document.createRange()
      r.selectNodeContents(document.querySelector('.tiptap'))
      r.collapse(false)
      window.getSelection().removeAllRanges()
      window.getSelection().addRange(r)
    })
    await field.press('Enter')
    await page.getByRole('button', { name: 'Bold', exact: true }).click()
    await field.pressSequentially('Verify')
    await page.getByRole('button', { name: 'Bold', exact: true }).click()
    await field.pressSequentially(' @thyrid')
    await page.getByRole('option').filter({ hasText: 'Paper' }).first().click()
    await look('Save note').click()
    await page.locator('.prose a[href*="/references/"]').waitFor()
    await page.reload()
    await page.locator('.prose strong').filter({ hasText: 'Verify' }).waitFor()
    await page.locator('.prose h2').filter({ hasText: 'Follow-up' }).waitFor()
    await page.locator('.note-details a[href*="/references/"]').waitFor()
    await page.locator('.note-details a[href="#quote-0"]').waitFor()
    assert(Number(await page.locator('.note-details dd').first().innerText()) > 4)
    await look('Check citation').click()
    await page.getByLabel('To-do', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Add to-do' }).click()
    await page.locator('.task a[href*="#quote-0"]').click()
    await page.locator('.connections .task').waitFor()
    await page.locator('.connections input').click()
    await page.locator('.connections .task').waitFor({ state: 'hidden' })
    await page.locator('.mast').getByText('To-dos').click()
    await page.waitForURL('**/hypothesis/todos')
    await page.reload()
    await page.locator('.completed .task').waitFor()
    await page.getByLabel('To-do', { exact: true }).fill('Revisit @crve')
    await page.getByRole('option').filter({ hasText: 'Note' }).first().click()
    await page.getByRole('button', { name: 'Add to-do' }).click()
    await page.locator('section:not(.completed) .task a').click()
    await page.locator('.connections .task').waitFor()
    const results = await page.request.get(
      'http://127.0.0.1:' + server.address().port + '/hypothesis/api/notebook-search?query=curve',
    )
    assert((await results.json()).some((hit) => hit.content.includes('Curve comparisons')))
    console.log('PASS notebook, highlight, Markdown, fuzzy mentions, citation tasks, backlinks and notebook search')
    console.log('PASS import, search, save, insert, reload and verify the exact passage')
  } finally {
    await browser?.close()
    server.close()
    await app.close()
  }
}
run()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(root, { force: true, recursive: true }))
