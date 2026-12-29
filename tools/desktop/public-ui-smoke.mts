// Check public seeding controls with one synthetic note in a disposable profile.
import { _electron } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { saveNote } from '../../src/core/notes'

const require = createRequire(import.meta.url)
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-public-ui-'))
const root = path.join(home, 'Hypothesis Library')
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
try {
  const note = await saveNote(root, { title: 'Synthetic public share', body: 'A synthetic research note for a public sharing smoke check.\n' })
  const env = { ...process.env, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath }
  delete env.ELECTRON_RUN_AS_NODE
  const packaged = process.env.HYPOTHESIS_PUBLIC_APP
  if (packaged) { delete env.HYPOTHESIS_DESKTOP_DEV; delete env.HYPOTHESIS_DEV_NODE }
  app = await _electron.launch({ executablePath: packaged || require('electron'), args: packaged ? [] : [path.resolve('tools/desktop/main.cjs')], env })
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }) as never })
  const page = await app.firstWindow()
  page.setDefaultTimeout(30_000)
  await page.getByRole('button', { name: 'Dismiss guide' }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Sharing', exact: true }).click()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const selection = page.getByRole('region', { name: 'Share an item' })
  const active = page.getByRole('region', { name: 'Active public shares' })
  await active.getByText('No active public shares.').waitFor()
  await selection.getByLabel('Paper or note').selectOption(JSON.stringify(['note', note.id]))
  await selection.getByRole('radio', { name: /^Public\b/ }).check()
  await selection.getByRole('checkbox', { name: /I intend to share .* publicly and have the right to do so/ }).check()
  await selection.getByRole('button', { name: 'Start public share' }).click()
  const share = active.locator('article').filter({ hasText: 'Synthetic public share' })
  await share.getByText(/Note · Active ·/).waitFor({ timeout: 90_000 })
  await share.getByText('Public magnet link').waitFor()
  assert.match(await share.locator('code').innerText(), /^magnet:\?xt=urn:btih:/)
  await share.getByRole('button', { name: 'Stop sharing' }).click()
  await active.getByText('No active public shares.').waitFor({ timeout: 30_000 })
  assert.equal(await active.locator('article').count(), 0)
  console.log('PASS: selected synthetic note started public seeding and stopped; peer reachability not tested')
} finally {
  if (app) await app.close()
  await rm(home, { recursive: true, force: true })
}
