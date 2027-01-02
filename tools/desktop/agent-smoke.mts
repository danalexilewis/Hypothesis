// Drives the real Electron app as an agent would: MCP over HTTP, a fictional
// library, and a pointer that must leave every change to the person.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron } from 'playwright'
import { ingestApprovedPdf } from '../../src/core/approved-import'
import { minimalPdf } from '../../src/core/pdf-fixture'

const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-agent-'))
const root = path.join(home, 'Hypothesis Library')
const state = path.join(home, 'Profile', 'services')
const shots = process.env.HYPOTHESIS_SCREENSHOTS
Object.assign(process.env, {
  HYPOTHESIS_LAYOUT_DIR: path.resolve('tools'),
  HYPOTHESIS_LAYOUT_PYTHON: path.resolve('tools/.venv/bin/python'),
  QMD_CONFIG_DIR: path.join(state, 'config'),
  XDG_CACHE_HOME: path.join(state, 'cache'),
})
const title = 'Timing of alpine flower visits'
const text = [title, 'Alpine plots flowered early after warm springs [1].', 'References', '[1] Vale. Meadow methods. doi:10.9999/meadow']
await mkdir(root, { recursive: true })
assert.equal((await ingestApprovedPdf(root, minimalPdf(text, title))).decision, 'study')

const env = { ...process.env, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath } as Record<string, string>
delete env.ELECTRON_RUN_AS_NODE
const app = await _electron.launch({
  executablePath: createRequire(import.meta.url)('electron'), args: [path.resolve('tools/desktop/main.cjs')], env,
})
try {
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = (async () => ({ response: 0 })) as never })
  const page = await app.firstWindow()
  page.setDefaultTimeout(60_000)
  page.on('pageerror', (error) => console.log('PAGEERROR', error.message))
  const shot = async (name: string) => { if (shots) { await page.waitForTimeout(800); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
  const token = (await readFile(path.join(state, 'mcp-token'), 'utf8')).trim()
  async function call(name: string, args: object = {}) {
    const response = await fetch('http://127.0.0.1:8787/mcp', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    })
    const { result } = await response.json()
    return { isError: !!result.isError, text: result.content[0].text as string, value: result.isError ? null : JSON.parse(result.content[0].text) }
  }

  // Reads
  const found = await call('search', { q: 'alpine', collection: 'references', limit: 5 })
  assert.equal(found.value?.hits.length, 1, found.text)
  const cited = await call('referenceSearch', { q: 'meadow', missing: true })
  assert.equal(cited.value.works[0].doi, '10.9999/meadow')
  assert.equal((await call('referenceLinks', { id: cited.value.works[0].id })).value.citedBy.items[0].work.title, title)

  // A suggestion reaches the review queue and nothing else
  const content = async () => (await readdir(path.join(root, 'content'), { recursive: true })).sort()
  const before = await content()
  const suggested = await call('suggestAbstracts', { items: [{ title: 'Spring snow and pollinators', abstract: 'Snow cover shifted visits by nine days.', doi: '10.9999/snow', journal: 'Field Notes', published: '2026', reason: 'It tests the same plots.' }] })
  assert.equal(suggested.value.results[0].status, 'waiting for review')
  assert.deepEqual(await content(), before)
  assert.equal((await call('search', { q: 'pollinators' })).value.hits.length, 0)

  // Consent, over the modal welcome guide
  const looking = call('lookAtScreen')
  await page.getByRole('button', { name: 'Allow pointer' }).waitFor()
  await shot('consent')
  await page.getByRole('button', { name: 'Allow pointer' }).click()
  const welcome = (await looking).value
  assert(welcome.window && welcome.controls.some((item: { name: string }) => item.name === 'Dismiss guide'), JSON.stringify(welcome))
  const dismiss = call('usePointer', { do: 'ask', name: 'Dismiss guide', say: 'Close this first.' })
  await page.locator('[data-turn="true"]').first().waitFor()
  await page.getByRole('button', { name: 'Dismiss guide' }).click()
  assert.equal((await dismiss).value.done, true)

  // It opens pages and points, but a button waits for a real press
  const opened = await call('usePointer', { do: 'open', name: 'Findings', say: 'New abstracts wait here.' })
  assert.equal(opened.value.now.heading, 'New findings', opened.text)
  const row = call('usePointer', { do: 'ask', name: 'Spring snow and pollinators', say: 'Your turn. Open the suggestion.' })
  await page.locator('p[data-turn="true"]').waitFor()
  await shot('ask')
  await page.evaluate(() => [...document.querySelectorAll('button')].find((item) => item.textContent?.includes('Spring snow'))!.dispatchEvent(new MouseEvent('click')))
  await page.waitForTimeout(300)
  assert.equal(await page.getByText('Abstract supplied by the agent').count(), 0, 'A scripted press must not count')
  await page.getByRole('button', { name: /Spring snow and pollinators/ }).click()
  assert.equal((await row).value.done, true)
  await page.getByText('Not checked against the source').waitFor()
  assert((await call('usePointer', { do: 'point', name: 'Add paper', say: 'Add opens the PDF import. You approve it there.' })).value.done)
  await page.waitForTimeout(700)
  const bar = (await page.getByText('Your agent is pointing').boundingBox())!
  for (const item of [page.getByRole('link', { name: /Add paper/ }).or(page.getByRole('button', { name: /Add paper/ })).first(), page.getByText('Add opens the PDF import.')]) {
    const box = (await item.boundingBox())!
    assert(box.y > bar.y + bar.height || box.y + box.height < bar.y, 'The bar must not cover what the agent points at')
  }
  await shot('finding')
  assert((await call('usePointer', { do: 'press', name: 'Reject' })).isError)
  assert((await call('usePointer', { do: 'point', name: 'No such thing' })).isError)

  // Unsaved words are never left behind by the agent
  await call('usePointer', { do: 'open', name: 'Notebook', within: 'Main navigation' })
  await page.getByRole('link', { name: 'New note', exact: true }).first().click()
  await page.getByLabel('Note title').fill('Private draft title')
  const screen = await call('lookAtScreen')
  assert(!screen.text.includes('Private draft title'))
  const leave = call('usePointer', { do: 'open', name: 'Settings', within: 'Main navigation' })
  await page.locator('p[data-turn="true"]').waitFor()
  assert.equal(await page.getByLabel('Note title').inputValue(), 'Private draft title')
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  assert.equal((await leave).value.done, false)
  assert.equal(await page.getByText('Your agent is pointing').count(), 0)

  // Stop takes permission away
  const again = call('usePointer', { do: 'say', say: 'Hello' })
  await page.getByRole('button', { name: 'Not now' }).click()
  assert.equal((await again).value.done, false)
  console.log('PASS agent search, reference graph, staged suggestion and hands-off pointer')
} finally {
  await app.close().catch(() => undefined)
  await rm(home, { recursive: true, force: true })
}
