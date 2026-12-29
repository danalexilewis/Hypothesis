// Record real Electron navigation using an isolated profile and synthetic research.
const { _electron } = require('playwright')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

async function main() {
  const out = path.resolve(process.env.HYPOTHESIS_WALKTHROUGH_OUT || 'library/pr-evidence/desktop-experience')
  await fs.mkdir(out, { recursive: true })
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'hypothesis-walkthrough-'))
  const root = path.join(profile, 'Hypothesis Library')
  const run = path.join(root, 'ingestion/2026-12-28T090000Z')
  await Promise.all(['Papers', 'watch', 'ingestion/2026-12-28T090000Z/open-science'].map(dir => fs.mkdir(path.join(root, dir), { recursive: true })))
  const markdown = path.join(profile, 'walkthrough-note.md')
  await fs.writeFile(markdown, 'Synthetic research note\n\nCompare methods across studies and keep a clear path back to each source.\n')
  const schedule = { weekday: 'sunday', time: '21:00', timezone: 'UTC' }
  await fs.writeFile(path.join(root, 'watch/registry.json'), JSON.stringify({ schedule, searches: [] }))
  const report = { id: 'open-science', kind: 'feed', ok: true, error: null, staged: 1, undated: 0, outsideWindow: 0, titleSkipped: 0 }
  await fs.writeFile(path.join(root, 'ingestion/latest.json'), JSON.stringify({ dir: '2026-12-28T090000Z' }))
  await fs.writeFile(path.join(run, 'run.json'), JSON.stringify({ startedAt: '2026-12-28T09:00:00Z', finishedAt: '2026-12-28T09:01:00Z', searches: [report] }))
  await fs.writeFile(path.join(run, 'open-science/items.json'), JSON.stringify({ items: [{
    id: 'synthetic-paper', title: 'How open notes support research teams', url: 'https://example.org/synthetic-study',
    publishedAt: '2026-12-20T00:00:00Z', summary: 'A synthetic study for the desktop walkthrough.',
    abstract: 'Researchers compared ways of organising reading notes. The synthetic results suggest that clear source links help a team return to evidence and share context.',
  }] }))
  execFileSync(process.env.HYPOTHESIS_LAYOUT_PYTHON || path.resolve('tools/.venv/bin/python'), ['-c', `
import pymupdf,sys
d=pymupdf.open(); d.set_metadata({'title':'Synthetic study of open research notes'})
p=d.new_page(); p.insert_text((60,80),'Abstract')
p.insert_text((60,110),'Researchers compared ways of organising reading notes across a synthetic team.')
p.insert_text((60,135),'Clear links helped researchers return to evidence and share context.')
p.insert_text((60,180),'Introduction')
p.insert_text((60,210),'This synthetic paper is used only to verify the Hypothesis desktop experience.')
d.save(sys.argv[1])`, path.join(root, 'Papers/walkthrough.pdf')])
  const packaged = process.env.HYPOTHESIS_WALKTHROUGH_APP
  const env = { ...process.env, HYPOTHESIS_TEST_HOME: profile }
  if (!packaged) { env.HYPOTHESIS_DESKTOP_DEV = '1'; env.HYPOTHESIS_DEV_NODE = process.execPath }
  else delete env.HYPOTHESIS_DESKTOP_DEV
  delete env.ELECTRON_RUN_AS_NODE
  let app, video, completed = false
  const timings = {}
  const pageErrors = []
  const started = Date.now()
  try {
    app = await _electron.launch({ executablePath: packaged ? path.resolve(packaged) : require('electron'), args: packaged ? [] : [path.resolve('tools/desktop/main.cjs')], env,
      recordVideo: { dir: out, size: { width: 1220, height: 816 } } })
    await app.evaluate(({ dialog }, file) => {
      dialog.showMessageBox = async () => ({ response: 0 })
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
    }, markdown)
    const page = await app.firstWindow()
    video = page.video()
    page.setDefaultTimeout(30000)
    page.on('pageerror', error => { pageErrors.push(error.message); console.error('PAGEERROR', error.message) })
    await page.getByRole('button', { name: 'Dismiss guide' }).click()
    await page.getByRole('heading', { name: 'Library', exact: true }).waitFor()
    timings.startupMs = Date.now() - started
    const pause = () => page.waitForTimeout(1100)
    async function frame(name) {
      await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await Promise.allSettled(document.getAnimations().filter(animation =>
          animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished))
      })
      await page.screenshot({ path: path.join(out, name + '.png') })
    }
    const nav = name => page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true })
    await frame('01-home'); await pause()
    await page.getByRole('link', { name: 'Findings (1)' }).click()
    await page.getByRole('heading', { name: 'New findings' }).waitFor()
    await frame('01a-findings'); await pause()
    let start = Date.now()
    await page.getByRole('button', { name: /How open notes support research teams/ }).click()
    await page.getByText('Researchers compared ways of organising reading notes.', { exact: false }).waitFor()
    timings.openFindingMs = Date.now() - start
    await frame('02-finding'); await pause()
    const swipe = async (dx, dy) => {
      const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'How open notes support research teams' }) })
      await card.evaluate(async element => { await Promise.allSettled(element.getAnimations().map(animation => animation.finished)) })
      const box = await card.boundingBox()
      const x = box.x + box.width / 2, y = box.y + 90
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 12 }); await page.mouse.up()
    }
    await swipe(-130, 0)
    await page.getByRole('button', { name: 'Undo last review' }).click()
    await page.getByRole('button', { name: 'Undo last review' }).waitFor({ state: 'hidden' })
    await swipe(0, -130)
    await page.getByRole('button', { name: 'Undo last review' }).click({ timeout: 10000 })
    await page.getByRole('button', { name: 'Undo last review' }).waitFor({ state: 'hidden' })
    await swipe(130, 0)
    start = Date.now()
    await page.getByRole('button', { name: /Synthetic study of open research notes/ }).click({ timeout: 90000 })
    await page.getByRole('heading', { name: 'Preview paper' }).waitFor()
    timings.previewDownloadMs = Date.now() - start
    await frame('03-preview'); await pause()
    await page.getByRole('button', { name: 'Add to library', exact: true }).click()
    await page.getByText('Paper added to your library.', { exact: false }).waitFor({ timeout: 120000 })
    await pause()
    start = Date.now(); await nav('Notebook').click()
    await page.getByRole('link', { name: 'New note', exact: true }).first().waitFor()
    timings.openNotebookMs = Date.now() - start
    await page.getByRole('link', { name: 'New note', exact: true }).first().click()
    await page.getByLabel('Note title').fill('Questions for the next review')
    await page.getByRole('textbox', { name: 'Note', exact: true }).fill('Compare the methods and follow the links back to each source.')
    await frame('04-note'); await pause()
    await page.getByRole('button', { name: 'Save note' }).click()
    await page.getByRole('heading', { name: 'Questions for the next review' }).waitFor({ timeout: 120000 })
    await page.getByRole('link', { name: 'Edit note' }).waitFor({ timeout: 120000 })
    await frame('04-saved'); await pause()
    await nav('Library').click()
    const search = page.getByRole('searchbox', { name: 'Search library' })
    await search.fill('researchers')
    await search.press('Enter')
    await page.getByRole('heading', { name: 'Search results' }).waitFor()
    await page.getByRole('link', { name: /How open notes support research teams/ }).first().waitFor({ timeout: 30000 })
    await frame('04a-search'); await pause()
    await nav('Sources').click()
    await page.getByRole('heading', { name: 'Sources', exact: true }).waitFor()
    await frame('05-sources'); await pause()
    await page.getByLabel('Appearance').selectOption('dark')
    await frame('06-dark'); await pause()
    await page.getByRole('link', { name: /How open notes support research teams/ }).first().click()
    await page.getByRole('heading', { name: 'How open notes support research teams' }).waitFor()
    await frame('07-reader'); await pause()
    // Exercise the real desktop IPC without opening a separate application.
    await app.evaluate(({ shell }) => { shell.openPath = async file => { globalThis.walkthroughOpenedPdf = file; return '' } })
    await page.getByRole('link', { name: 'Open PDF' }).click()
    await page.getByText('Opened in your PDF app.').waitFor()
    const openedPdf = await app.evaluate(() => globalThis.walkthroughOpenedPdf)
    if (!(await fs.readFile(openedPdf)).subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('The native viewer did not receive the verified PDF.')
    await page.getByRole('link', { name: 'Add to-do' }).first().click()
    await page.getByLabel('To-do', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Add to-do' }).click()
    await page.locator('.task a').waitFor()
    await frame('08-tasks'); await pause()
    await nav('Citation graph').click()
    await page.getByRole('heading', { name: 'Citation graph' }).waitFor()
    await frame('08a-graph'); await pause()
    await nav('Saved searches').click()
    await page.getByRole('button', { name: 'Latest run' }).click()
    await page.getByRole('heading', { name: 'Latest run' }).waitFor()
    await frame('08b-run'); await pause()
    await nav('Settings').click(); await page.getByRole('heading', { name: 'Scheduled searches' }).waitFor()
    await frame('09-settings'); await pause()
    await nav('Help').click(); await page.getByRole('heading', { name: 'Help', exact: true }).waitFor()
    await frame('10-help'); await pause()
    await page.getByRole('navigation', { name: 'Help topics' }).getByRole('link', { name: 'Paper assembly' }).click()
    await page.getByRole('heading', { name: 'How a paper is assembled' }).waitFor()
    await frame('10a-topic'); await pause()
    await page.getByRole('button', { name: 'Back to main menu' }).click()
    await pause()
    await nav('Import').click()
    await page.getByRole('heading', { name: 'Choose a PDF' }).waitFor()
    await page.getByRole('heading', { name: 'Choose Markdown, text, or Word (.docx)' }).waitFor()
    await frame('11-import'); await pause()
    await page.getByRole('button', { name: 'Choose Markdown, text, or Word (.docx)' }).click()
    const textReview = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Review document' }) })
    await textReview.getByText('Compare methods across studies', { exact: false }).waitFor()
    await textReview.evaluate(element => element.scrollIntoView({ block: 'center' }))
    await frame('11a-markdown-preview'); await pause()
    await textReview.getByRole('button', { name: 'Close', exact: true }).click()
    await page.getByRole('button', { name: 'History', exact: true }).click()
    await page.getByRole('heading', { name: 'Import history' }).waitFor()
    await frame('11b-history'); await pause()
    await nav('Sharing').click(); await page.getByRole('heading', { name: 'Sharing', exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Receive network Markdown' }).waitFor()
    await frame('12-receive'); await pause()
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('No active public shares.').waitFor()
    await frame('12-sharing'); await pause()
    if (pageErrors.length) throw new Error('Renderer errors occurred during the walkthrough: ' + pageErrors.join('; '))
    await fs.writeFile(path.join(out, 'timings.json'), JSON.stringify(timings, null, 2) + '\n')
    completed = true
    console.log('Walkthrough verified:', JSON.stringify(timings))
  } finally {
    if (app) await app.close()
    if (video) await fs.copyFile(await video.path(), path.join(out, completed ? 'walkthrough.webm' : 'walkthrough-failed.webm'))
    await fs.rm(profile, { force: true, recursive: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
