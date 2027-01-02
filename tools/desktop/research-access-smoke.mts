// Disposable desktop profile, synthetic articles and intercepted provider responses.
import { _electron } from 'playwright'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { minimalPdf } from '../../src/core/pdf-fixture'
import { ingestApprovedPdf } from '../../src/core/approved-import'
import { loadManifest } from '../../src/core/store'

const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-access-'))
const root = path.join(home, 'Hypothesis Library')
const state = path.join(home, 'Profile', 'services')
const campus = 'https://library.example.edu/'
const unexpected: string[] = []
Object.assign(process.env, {
  HYPOTHESIS_ROOT: root,
  HYPOTHESIS_STATE_DIR: state,
  HYPOTHESIS_LAYOUT_DIR: path.resolve('tools'),
  HYPOTHESIS_LAYOUT_PYTHON: path.resolve('tools/.venv/bin/python'),
  XDG_CACHE_HOME: path.join(state, 'cache'),
  QMD_CONFIG_DIR: path.join(state, 'config'),
})
const env: Record<string, string> = {
  ...process.env,
  HYPOTHESIS_TEST_HOME: home,
  HYPOTHESIS_DESKTOP_DEV: '1',
  HYPOTHESIS_DEV_NODE: process.execPath,
}
delete env.ELECTRON_RUN_AS_NODE
const pdf = minimalPdf(
  ['Alpine field methods', 'The celadon flowers opened earlier after the spring thaw.'],
  'Alpine field methods',
)
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
async function launch(link?: string) {
  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.resolve('tools/desktop/main.cjs'), ...(link ? [link] : [])],
    env,
  })
  await app.evaluate(
    ({ dialog, shell }, data) => {
      dialog.showMessageBox = async () => ({ response: 0 }) as never
      const calls: string[] = []
      const opened: string[] = []
      shell.openExternal = async (url) => {
        opened.push(url)
      }
      Object.assign(globalThis, { calls, opened })
      const originalFetch = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        if (url.hostname === '127.0.0.1' && url.pathname === '/hypothesis/api/links') return originalFetch(input, init)
        calls.push(url.hostname)
        const doi = url.pathname.replace(/^\/(v2\/|works\/doi:)/, '')
        if (url.hostname === 'api.unpaywall.org' && url.searchParams.get('email') === 'demo@example.org')
          return Response.json({
            doi,
            oa_locations: [
              {
                url_for_landing_page: 'https://kar.kent.ac.uk/12345/',
                url_for_pdf: 'https://kar.kent.ac.uk/12345/1/article.pdf',
                version: 'acceptedVersion',
                license: 'cc-by',
              },
            ],
          })
        if (
          url.hostname === 'api.openalex.org' &&
          new Headers(init?.headers).get('authorization') === 'Bearer synthetic-key'
        )
          return Response.json({
            doi: 'https://doi.org/' + doi,
            id: 'https://openalex.org/W12345',
            locations: [],
            has_content: { pdf: true },
          })
        if (url.hostname === 'kar.kent.ac.uk')
          return new Response(new Uint8Array(data), { headers: { 'Content-Type': 'application/pdf' } })
        throw Error('Unexpected provider request')
      }
    },
    [...pdf],
  )
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  page.on('pageerror', (e) => console.log(e.message))
  if (link) await page.waitForURL('**/references/**')
  await page.getByText('Dismiss guide', { exact: true }).click()
  const origin = new URL(page.url()).origin
  await page.route(
    (url) => url.origin !== origin || /\/api\/research(?:\/core)?$/.test(url.pathname),
    async (route) => {
      unexpected.push(route.request().url())
      await route.abort()
    },
  )
  return page
}
try {
  let page = await launch()
  const route = (suffix: string) => page.goto(new URL('/hypothesis' + suffix, page.url()).href)
  const calls = () => app!.evaluate(() => (globalThis as any).calls as string[])
  const opened = () => app!.evaluate(() => (globalThis as any).opened as string[])
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await route('/settings?view=research')
  await page.getByLabel('Library website').fill(campus)
  await click('Save library link')
  await page.getByText('Library link saved.', { exact: true }).waitFor()
  assert.deepEqual(await calls(), [])
  assert.deepEqual(await opened(), [])
  for (const [source, label, value] of [
    ['Unpaywall', 'Contact email', 'demo@example.org'],
    ['OpenAlex', 'Personal API key', 'synthetic-key'],
  ]) {
    const region = page.getByRole('region', { name: source })
    await region.getByLabel(label).fill(value)
    await region.getByRole('button', { name: 'Test and save' }).click()
    await page.getByText(source + ' saved on this device.', { exact: true }).waitFor()
    assert(!(await readFile(path.join(state, 'research', source.toLowerCase() + '.enc'))).includes(value))
  }
  assert.equal((await calls()).length, 2)
  console.log('Connections saved')
  const paper = await ingestApprovedPdf(
    root,
    minimalPdf(
      [
        'Valley surveys',
        'The work was repeated [1].',
        'References',
        '[1] Vale. Alpine field methods. doi:10.9999/field-study',
        '[2] Jones. Another study. doi:10.9999/meadows',
        '[3] Green. Last study. doi:10.9999/valleys',
      ],
      'Valley surveys',
    ),
  )
  assert.equal(paper.decision, 'study')
  console.log('Synthetic paper ready')
  for (const doi of ['10.9999/meadows', '10.9999/valleys']) {
    const result = await page.evaluate(
      (doi) => window.hypothesisResearch!.lookup({ doi }, ['openalex', 'unpaywall']),
      doi,
    )
    assert.equal(result.copies.length, 2, JSON.stringify(result))
    assert(!JSON.stringify(result).includes('synthetic-key'))
  }
  console.log('PASS Settings save and two lookups')
  await app!.close()
  page = await launch()
  await route('?q=valley&scope=references')
  await click('Find article')
  let coreCalls = 0
  await page.route('**/api/research/core', async (route) => {
    coreCalls++
    assert.deepEqual(route.request().postDataJSON(), { doi: '10.9999/field-study' })
    if (coreCalls === 1) {
      await route.fulfill({ status: 502, json: { message: 'CORE is unavailable. Try again later.' } })
    } else {
      await route.fulfill({ json: { record: 'https://core.ac.uk/works/123' } })
    }
  })
  const search = page.getByRole('button', { name: 'Search for copies' })
  await search.waitFor()
  assert.deepEqual(await calls(), [])
  assert.equal(coreCalls, 0)
  await search.click()
  await page.getByText('CORE is unavailable. Try again later.').waitFor()
  assert.equal(coreCalls, 1)
  await page.getByText('Accepted manuscript', { exact: true }).waitFor()
  assert.equal((await calls()).length, 2)
  await search.click()
  await page.getByRole('link', { name: 'Open CORE record ↗' }).waitFor()
  assert.equal(coreCalls, 2)
  await page.getByRole('button', { name: 'Select copy' }).first().click()
  await click('Preview PDF')
  await click('Cancel')
  assert.equal(Object.keys((await loadManifest(root)).documents).length, 1)
  await click('Preview PDF')
  await click('Approve and add PDF')
  await page.getByText('Paper saved. Indexed by QMD.', { exact: false }).waitFor({ timeout: 60000 })
  await page.getByRole('link', { name: 'Open paper', exact: true }).click()
  await page.locator('#paper-review').getByText('Unchecked', { exact: true }).waitFor()
  await route('?q=celadon&scope=references')
  await page.getByText('Read page 1', { exact: true }).first().waitFor()
  await route('/settings?view=research')
  await page.getByRole('region', { name: 'OpenAlex' }).getByRole('button', { name: 'Disconnect' }).click()
  await page.getByText('OpenAlex disconnected.', { exact: true }).waitFor()
  console.log(
    'PASS restart, no startup traffic, university preview, cancellation, approval, QMD, independent review and disconnect',
  )
  const beforeCampus = await calls()
  await route('/graph?view=references&filter=missing')
  const work = page
    .locator('#citations article')
    .filter({ has: page.locator('a[href="https://doi.org/10.9999/meadows"]') })
  await work.getByRole('button', { name: 'Review later' }).click()
  await work.getByText('Later', { exact: true }).waitFor()
  const find = work.getByRole('button', { name: 'Find article', exact: true })
  await find.click()
  const library = work.getByRole('link', { name: 'Open university library' })
  await library.waitFor()
  assert.equal(await library.getAttribute('href'), campus)
  assert.equal(await library.getAttribute('target'), '_blank')
  assert.match((await library.getAttribute('rel')) ?? '', /\bnoreferrer\b/)
  assert.deepEqual(await opened(), [])
  await click('Retry later')
  await page.getByRole('link', { name: 'Retry list (1)', exact: true }).click()
  await page.waitForURL((url) => url.searchParams.get('filter') === 'retry')
  await page.reload()
  await work.getByText('Later', { exact: true }).waitFor()
  await find.click()
  await work.getByRole('button', { name: 'Remove from retry list' }).waitFor()
  await library.click()
  assert.deepEqual(await opened(), [campus])
  assert.equal(app!.windows().length, 1)
  const file = path.join(home, 'meadows.pdf')
  await writeFile(
    file,
    minimalPdf(['Another study', 'We tracked flowering times in mountain meadows.'], 'Another study'),
  )
  await app!.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
  }, file)
  await click('Choose a local PDF')
  await click('Choose PDF')
  await page.getByText('Full PDF screened', { exact: false }).waitFor()
  assert.equal(Object.keys((await loadManifest(root)).documents).length, 2)
  await page.getByRole('link', { name: 'Retry list (1)', exact: true }).waitFor()
  await click('Add to library')
  await page.getByText('Paper saved. Indexed by QMD.', { exact: false }).waitFor({ timeout: 60000 })
  await work.waitFor({ state: 'detached' })
  await page.getByRole('link', { name: 'Open paper', exact: true }).click()
  await page.locator('#paper-review').getByText('Later', { exact: true }).waitFor()
  await route('/graph?view=references&filter=retry')
  await page.getByRole('link', { name: 'Retry list (0)', exact: true }).waitFor()
  assert.equal(await page.locator('#citations article').count(), 0)
  assert.deepEqual(await opened(), [campus])
  assert.deepEqual(await calls(), beforeCampus)
  assert.equal(coreCalls, 2)
  assert.deepEqual(unexpected, [])
  console.log('PASS library handoff, retry reload, local approval, empty retry list and preserved Later review')
  const article = 'hypothesis://article/doi/10.9999/field-study'
  await app!.evaluate(({ app }, link) => {
    app.emit('open-url', { preventDefault() {} } as Electron.Event, link)
  }, article + '?page=1')
  await page.waitForURL('**/references/**#page-1')
  await page.getByRole('button', { name: 'Copy article link' }).waitFor()
  await page.locator('#page-1').getByText(/celadon/).first().waitFor()
  assert.deepEqual(await calls(), beforeCampus)
  const target = page.url().split('#')[0]
  await app!.close()
  page = await launch(article)
  assert.equal(new URL(page.url()).pathname, new URL(target).pathname)
  assert.deepEqual(await calls(), [])
  console.log('PASS article launch at startup and while running, page jump, no provider traffic')
} finally {
  await app?.close()
  await rm(home, { recursive: true, force: true })
}
