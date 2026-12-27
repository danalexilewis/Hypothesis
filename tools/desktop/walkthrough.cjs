// Optional review capture. Install Playwright separately and point NODE_PATH at its node_modules.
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
  const app = await _electron.launch({
    executablePath: path.resolve('library/desktop/Hypothesis-darwin-arm64/Hypothesis.app/Contents/MacOS/Hypothesis'),
    args: [], env, recordVideo: { dir: out, size: { width: 1220, height: 816 } },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    const capture = async name => {
      await page.screenshot({ path: path.join(frames, name + '.png'), scale: 'css' })
      return { file: name + '.png' }
    }
    const nav = name => page.locator('nav').getByText(name, { exact: true })
    const steps = []
    async function click(name, target, visible, action, consequence) {
      await target.waitFor()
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
    await wait(1600)
    await page.locator('header').getByText('Import PDFs').click()
    await page.getByRole('button', { name: 'Import Papers folder' }).waitFor()
    await capture('import')
    await wait(2100)
    await click('notes', nav('Notes'), page.getByLabel('Note title'), 'Open Notes', 'Start a note in an empty test library')
    await page.getByLabel('Note title').pressSequentially(title, { delay: 64 })
    await page.getByLabel('Note', { exact: true }).pressSequentially(text, { delay: 43 })
    await click('save', page.getByRole('button', { name: 'Save note' }), heading,
      'Save the synthetic checklist', 'The note opens and its Markdown file exists on disk')
    const file = path.join(profile, 'Hypothesis Library/content/notes/literature-review-checklist.md')
    assert(fs.readFileSync(file, 'utf8').includes(text))
    await page.reload()
    await page.getByText(text, { exact: true }).waitFor()
    await wait(1400)
    await nav('Library').click()
    const search = page.locator('input[name=q]')
    await search.pressSequentially('checklist', { delay: 140 })
    const before = await capture('query')
    await wait(1300)
    await search.press('Enter')
    const result = page.locator('article a[href$="/notes/literature-review-checklist"]')
    await result.waitFor()
    const token = fs.readFileSync(path.join(profile, 'Profile/services/mcp-token'), 'utf8').trim()
    const response = await fetch('http://127.0.0.1:8787/mcp', {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: { q: 'checklist' } } }),
    })
    assert.equal(response.status, 200)
    const hits = JSON.parse((await response.json()).result.content[0].text).hits
    const href = await result.getAttribute('href')
    assert(hits.some(hit => '/hypothesis' + hit.href === href))
    steps.push({ action: 'Press Enter to search for checklist', consequence: 'qmd and the read-only MCP search return the same note',
      before, after: await capture('results') })
    await wait(1800)
    await click('reopen', result, heading, 'Open the matching result', 'The saved checklist is still readable after a reload')
    await page.getByText(text, { exact: true }).waitFor()
    await wait(2400)
    fs.writeFileSync(path.join(frames, 'manifest.json'), JSON.stringify({ version: 1, title: 'Hypothesis desktop  /  Local notes and agent search', columns: 1, steps }))
    console.log('Verified note persistence and authenticated MCP results')
    await page.keyboard.press('Meta+k')
    await page.getByPlaceholder('Search the library, or jump').waitFor()
    await capture('commander')
    await page.keyboard.press('Escape')
    await page.reload()
    for (const name of ['Projects', 'Graph', 'Handbook']) {
      if (name !== 'Projects') await nav('More').click()
      await nav(name === 'Graph' ? 'Citation graph' : name).click()
      await page.waitForURL('**/hypothesis/' + name.toLowerCase())
      await wait(450)
      await capture(name.toLowerCase())
    }
  } finally {
    await app.close()
    fs.rmSync(profile, { force: true, recursive: true })
  }
}
record().catch(error => { console.error(error.message); process.exitCode = 1 })
