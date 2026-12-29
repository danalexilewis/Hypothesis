// Only synthetic inputs through the same preview and approval path as the UI.
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const timing = 'We interviewed each pupil seven days after the visit.'
const notes = 'We asked them to describe the river without looking at their notes.'
const body = [
  '## Summary', timing, '', '## Methods', 'Each class visited the same stretch of river.', '',
  timing + ' ' + notes, '', '## Results', 'Pupils recalled several features of the river.', '',
  ...Array.from({ length: 12 }, (_, i) => 'Observations from group ' + (i + 1) + ' were recorded.\r\n'),
].join('\r\n')
const claims = [
  'One study explored memories of a river visit.',
  'The interviews took place a week later.',
  'Pupils described the river without using their notes.',
]
const title = 'What pupils remember'
const button = (page, name) => page.getByRole('button', { name, exact: true })

async function approve(page, file, title) {
  const result = await page.evaluate(async ({ file, title }) => {
    const request = async body => (await fetch('/hypothesis/api/text-preview', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })).json()
    const preview = await request({ action: 'preview', path: file })
    if (preview.status !== 'ready') throw Error('Preview failed ' + preview.status)
    return request({ action: 'approve', token: preview.token, title })
  }, { file, title })
  assert.equal(result.status, 'approved')
  return result.result.id
}

async function selectClaim(page, text) {
  await page.locator('.tiptap').evaluate((el, value) => {
    el.focus()
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const node = walker.currentNode
      const start = node.textContent.indexOf(value)
      if (start === -1) continue
      const range = new Range()
      range.setStart(node, start)
      range.setEnd(node, start + value.length)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      return
    }
    throw new Error('Claim not found in the draft.')
  }, text)
  await page.waitForFunction(text => window.getSelection().toString() === text, text)
  await button(page, 'Cite').click()
  await page.locator('.selected-claim').filter({ hasText: text }).waitFor()
}

async function author(page, dir, app) {
  const sourcePath = path.join(dir, 'river.md')
  await fs.writeFile(sourcePath, body)
  const id = await approve(page, sourcePath, title)
  const library = path.join(dir, 'Hypothesis Library')
  const highlights = async () => JSON.parse(await fs.readFile(path.join(library, 'library/highlights.json'), 'utf8')).highlights
  const url = new URL('/hypothesis/', page.url()).href
  await page.goto(url + 'references/' + id)
  await page.locator('.reading [data-offset]').filter({ hasText: timing }).nth(1).evaluate((block, text) => {
    const range = new Range()
    range.setStart(block.firstChild, 0)
    range.setEnd(block.firstChild, text.length)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
  }, timing)
  await page.keyboard.press('Alt+h')
  await page.locator('.annotation').click()
  await page.getByLabel('Private annotation (optional)').fill('Private reminder for the reviewer.')
  await button(page, 'Save annotation').click()
  await page.getByText('Annotation saved.').waitFor()
  await page.goto(url + 'notes?new=1')
  await page.getByLabel('Note title', { exact: true }).fill('Learning beyond the classroom')
  const field = page.getByRole('textbox', { name: 'Note', exact: true })
  async function writeClaims() {
    await field.fill(claims[0])
    for (const text of claims.slice(1)) {
      await field.press('End')
      await field.press('Enter')
      await page.keyboard.insertText(text)
    }
  }
  await writeClaims()
  const before = await field.innerText()
  const search = page.getByRole('searchbox', { name: 'Search local sources' })
  await selectClaim(page, claims[2])
  await search.fill('remember')
  const matches = page.locator('.evidence-results button')
  await matches.filter({ hasText: notes }).waitFor()
  assert((await matches.first().innerText()).includes('My highlight'))
  await matches.filter({ hasText: notes }).click()
  await page.locator('.evidence-reading mark').filter({ hasText: notes }).waitFor()
  await button(page, 'Open full source').click()
  await page.locator('.expanded .evidence-reading').evaluate(el => { el.scrollTop = el.scrollHeight })
  await button(page, 'Return to draft').click()
  assert.equal(await field.innerText(), before)
  await page.waitForFunction(text => window.getSelection()?.toString() === text, claims[2])
  assert.equal((await highlights()).length, 1)
  const anchors = field.locator('a[href^="#hyp-cite-"]')
  assert.equal(await anchors.count(), 0)
  await selectClaim(page, claims[1])
  await matches.filter({ hasText: timing }).first().click()
  await field.press('End')
  await page.keyboard.insertText('Updated draft.')
  await button(page, 'Cite passage').click()
  await page.getByRole('alert').filter({ hasText: 'The draft changed' }).waitFor()
  await button(page, 'Return to draft').click()
  assert.match(await field.innerText(), /Updated draft/)
  assert.equal(await anchors.count(), 0)
  await writeClaims()
  for (const [index, text] of claims.entries()) {
    await selectClaim(page, text)
    if (index === 2) {
      await search.fill('looking at their notes')
      await matches.filter({ hasText: notes }).waitFor()
    }
    const result = matches.filter({ hasText: index === 1 ? timing : 'Whole work' })
    await result.first().click()
    if (index === 2) {
      // A writer can choose their own words anywhere in the full text.
      await page.locator('.evidence-reading [data-offset]').filter({ hasText: notes }).evaluate((block, text) => {
        const start = block.firstChild.textContent.indexOf(text)
        const range = new Range()
        range.setStart(block.firstChild, start)
        range.setEnd(block.firstChild, start + text.length)
        window.getSelection().removeAllRanges()
        window.getSelection().addRange(range)
      }, notes)
      await page.locator('.selection-excerpt').filter({ hasText: notes }).waitFor()
    }
    await button(page, index === 0 ? 'Cite whole work' : 'Cite passage').click()
    await anchors.nth(index).waitFor()
    assert.equal((await highlights()).length, index === 2 ? 2 : 1)
  }
  assert.equal((await highlights())[0].annotation, 'Private reminder for the reviewer.')
  assert.equal(await page.locator('.citation-list li').count(), 1)
  await button(page, 'Complete missing details').click()
  await page.getByLabel('Author (optional)').fill('M. Chen')
  await page.getByLabel('Year (optional)').fill('2025')
  await button(page, 'Update references').click()
  await page.waitForFunction(() => [...document.querySelectorAll('.tiptap a')].every(a => a.textContent === '(Chen, 2025)'))
  const destinations = await anchors.evaluateAll(links => links.map(a => a.getAttribute('href')))
  assert.equal(new Set(destinations).size, 3)
  await page.getByLabel('Citation style').selectOption('numbered')
  await page.waitForFunction(() => [...document.querySelectorAll('.tiptap a')].every(a => a.textContent === '[1]'))
  assert.deepEqual(await anchors.evaluateAll(links => links.map(a => a.getAttribute('href'))), destinations)
  await button(page, 'Save note').click()
  await page.getByRole('link', { name: 'Edit note' }).waitFor({ timeout: 120000 })
  await page.reload()
  const saved = page.locator('.prose a[href^="#hyp-cite-"]')
  assert.deepEqual(await saved.evaluateAll(links => links.map(a => a.getAttribute('href'))), destinations)
  await saved.nth(1).click()
  await page.locator('.evidence-reading mark').waitFor()
  assert.equal(await page.locator('.evidence-reading mark').textContent(), timing)
  await button(page, 'Return to draft').click()
  await page.getByRole('link', { name: 'Edit note' }).click()
  await anchors.nth(2).waitFor()
  assert.deepEqual(await anchors.allTextContents(), ['[1]', '[1]', '[1]'])
  await anchors.nth(2).click()
  await page.locator('.evidence-reading mark').filter({ hasText: notes }).waitFor()
  await button(page, 'Return to draft').click()
  await anchors.nth(2).evaluate(link => {
    const range = new Range()
    range.selectNodeContents(link)
    range.collapse(false)
    link.closest('[contenteditable]').focus()
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await page.keyboard.press('Backspace')
  await page.waitForFunction(() => document.querySelectorAll('.tiptap a[href^="#hyp-cite-"]').length === 2)
  assert.equal(await page.locator('.citation-list li').count(), 1)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await anchors.nth(2).waitFor()
  assert.deepEqual(await anchors.evaluateAll(links => links.map(a => a.getAttribute('href'))), destinations)
  await page.getByLabel('Citation style').selectOption('author-year')
  await page.waitForFunction(() => document.querySelector('.tiptap a')?.textContent === '(Chen, 2025)')
  await button(page, 'Save note').click()
  await page.getByRole('link', { name: 'Edit note' }).waitFor({ timeout: 120000 })
  assert.deepEqual(await saved.allTextContents(), ['(Chen, 2025)', '(Chen, 2025)', '(Chen, 2025)'])
  console.log('PASS: draft retention, exact highlights, source preview, both citation styles and saved destinations')

  // Simulate an external Markdown editor moving three identical labels.
  const note = path.join(library, 'content/notes/learning-beyond-the-classroom.md')
  const raw = await fs.readFile(note, 'utf8')
  const paragraphs = raw.split('\n\n')
  const cited = paragraphs.filter(p => p.includes('](#hyp-cite-'))
  assert.equal(cited.length, 3)
  const reordered = paragraphs.map(p => p.includes('](#hyp-cite-') ? cited.pop() : p)
  const references = reordered.indexOf('<!-- hypothesis:references -->')
  assert(references > 0)
  reordered.splice(references, 0, 'See [the classroom exercise](/notes/private-fieldwork#quote-1).')
  const moved = reordered.join('\n\n')
  await fs.writeFile(note, moved)
  const reversed = [...destinations].reverse()
  const savedFile = await fs.readFile(note, 'utf8')
  assert.deepEqual([...savedFile.matchAll(/\]\((#hyp-cite-[a-z0-9-]+)\)/g)].map(m => m[1]), reversed)
  await page.reload()
  await page.getByRole('link', { name: 'the classroom exercise', exact: true }).waitFor()
  assert.deepEqual(await saved.evaluateAll(links => links.map(a => a.getAttribute('href'))), reversed)
  await page.getByRole('link', { name: 'Edit note' }).click()
  await anchors.nth(2).waitFor()
  await page.getByLabel('Citation style').selectOption('numbered')
  await page.waitForFunction(() => document.querySelector('.tiptap a')?.textContent === '[1]')
  const file = path.join(dir, 'draft.md')
  await app.evaluate(({ BrowserWindow }, path) => {
    const session = BrowserWindow.getAllWindows()[0].webContents.session
    globalThis.copySaved = new Promise(resolve => {
      session.once('will-download', (_, item) => {
        item.setSavePath(path)
        item.once('done', (_, state) => resolve(state))
      })
    })
  }, file)
  await button(page, 'Save Markdown copy').click()
  await page.waitForFunction(() => document.querySelector('.copy-action button')?.disabled === false)
  const error = page.locator('.copy-action [role="alert"]')
  if (await error.count()) throw new Error(await error.innerText())
  assert.equal(await app.evaluate(() => Promise.race([
    globalThis.copySaved, new Promise(resolve => setTimeout(() => resolve('Download timed out'), 10000)),
  ])), 'completed')
  const copy = await fs.readFile(file, 'utf8')
  assert.match(copy, /style: numbered/)
  assert(!copy.includes('page:'), 'The file cannot invent page numbers for a Markdown source.')
  assert.match(copy, /See the classroom exercise\./)
  assert.equal(copy.split('## References').length, 2)
  assert.equal(copy.split('M. Chen (2025). What pupils remember').length, 2)
  assert.deepEqual([...copy.matchAll(/\]\((#hyp-cite-[a-z0-9-]+)\)/g)].map(m => m[1]), reversed)
  for (const hidden of [timing, notes, 'Private reminder', 'private-fieldwork', '/notes/', 'linkedItems:', 'created:', dir, id])
    assert(!copy.includes(hidden), 'Leaked private or unrelated material ' + hidden)
  assert.equal(await fs.readFile(note, 'utf8'), moved)
  assert.equal(await fs.readFile(sourcePath, 'utf8'), body)
  await fs.writeFile(note, moved + '\nExternally changed.')
  await button(page, 'Save note').click()
  await page.getByRole('alert').filter({ hasText: 'changed on disk' }).waitFor()
  assert.deepEqual(await anchors.allTextContents(), ['[1]', '[1]', '[1]'])
  assert.equal(await fs.readFile(note, 'utf8'), moved + '\nExternally changed.')
  console.log('PASS: exported only the reordered draft, its three destinations and one numbered reference')
}

async function review(page, dir) {
  const file = path.join(dir, 'draft.md')
  const copy = await fs.readFile(file, 'utf8')
  const url = new URL('/hypothesis/', page.url()).href
  const external = []
  await page.route('**/*', route => {
    const target = new URL(route.request().url())
    if (target.origin === new URL(url).origin) return route.continue()
    external.push(target.origin)
    return route.abort()
  })
  const draft = await approve(page, file, 'Review copy')
  await page.goto(url + 'references/' + draft)
  const links = page.locator('.reviewed-draft a[href^="#hyp-cite-"]')
  const checkReference = async () => {
    await links.nth(2).waitFor()
    assert.deepEqual(await links.allTextContents(), ['[1]', '[1]', '[1]'])
    assert.equal(await page.locator('.citation-list li').count(), 1)
    assert.match(await page.locator('.citation-list').innerText(), /M. Chen \(2025\)\. What pupils remember/)
    assert(!(await page.locator('body').innerText()).includes('Private reminder'))
  }
  await checkReference()
  const checkUnavailable = async message => {
    await links.nth(1).click()
    await page.getByRole('alert').filter({ hasText: message }).waitFor()
    assert.equal(await page.locator('.evidence-reading mark').count(), 0)
    await button(page, 'Return to draft').click()
    await checkReference()
  }
  await checkUnavailable(/no matching copy/)
  const wrong = path.join(dir, 'different.md')
  await fs.writeFile(wrong, body + 'An edit elsewhere in the same study.')
  await approve(page, wrong, title)
  await checkUnavailable(/has changed/)
  await approve(page, path.join(dir, 'river.md'), 'River study under another name')
  for (const [index, expected] of [notes, timing, null].entries()) {
    await links.nth(index).click()
    await page.getByRole('heading', { name: 'River study under another name' }).waitFor()
    const region = page.getByRole('region', { name: 'Source text' })
    if (expected) {
      assert.equal(await region.locator('mark').textContent(), expected)
      assert.equal(await page.locator('.evidence-source small').textContent(), 'Methods · Paragraph 2')
    } else {
      assert.equal(await region.locator('mark').count(), 0)
      assert.equal(await page.locator('.evidence-source small').textContent(), 'Whole work')
    }
    await button(page, 'Return to draft').click()
  }
  await button(page, 'Original Markdown').click()
  await page.locator('.reading').getByText(/hypothesisDraft: 1/).first().waitFor()
  await button(page, 'Review draft').click()
  await checkReference()
  await page.setViewportSize({ width: 390, height: 740 })
  await links.first().press('Enter')
  await page.locator('.evidence-reading mark').waitFor()
  assert.equal(await page.evaluate(() => document.body.scrollWidth > window.innerWidth), false)
  await page.waitForFunction(() => {
    const link = document.querySelector('.reviewed-draft a[href^="#hyp-cite-"]').getBoundingClientRect()
    return link.top >= document.querySelector('.app-topbar').getBoundingClientRect().bottom &&
      link.bottom < document.querySelector('.evidence-panel').getBoundingClientRect().top
  })
  await button(page, 'Open full source').click()
  await page.locator('.expanded .evidence-reading mark').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.evidence-panel:not(.expanded)').waitFor()
  await button(page, 'Return to draft').press('Enter')
  await page.waitForFunction(() => document.activeElement?.getAttribute('href')?.startsWith('#hyp-cite-'))
  assert.equal(await fs.readFile(file, 'utf8'), copy)
  assert.deepEqual(external, [])
  console.log('PASS: offline copy review with missing, changed and renamed matching sources, two exact passages and one whole work')
}

module.exports = { author, review }
