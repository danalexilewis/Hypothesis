// Exercise the trusted preload bridge and native dialog without opening a real picker.
import { _electron } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-text-chooser-'))
let app: Awaited<ReturnType<typeof _electron.launch>> | undefined
try {
  const env = { ...process.env, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: require('electron'), args: [path.resolve('tools/desktop/main.cjs')], env })
  const page = await app.firstWindow()
  await app.evaluate(({ dialog }) => {
    ;(globalThis as Record<string, unknown>).textChooserCalls = []
    dialog.showOpenDialog = (async (_window: unknown, options: unknown) => {
      const calls = (globalThis as Record<string, unknown>).textChooserCalls as unknown[]
      calls.push(options)
      return calls.length === 1 ? { canceled: false, filePaths: ['/local/example.docx', '/local/ignored.txt'] } : { canceled: true, filePaths: ['/local/ignored.txt'] }
    }) as typeof dialog.showOpenDialog
  })
  await page.waitForFunction(() => Boolean(window.hypothesisDesktop?.chooseText))
  assert.equal(await page.evaluate(() => window.hypothesisDesktop!.chooseText!()), '/local/example.docx')
  assert.equal(await page.evaluate(() => window.hypothesisDesktop!.chooseText!()), null)
  const calls = await app.evaluate(() => (globalThis as Record<string, unknown>).textChooserCalls) as Array<{ properties: string[]; filters: { extensions: string[] }[] }>
  assert.deepEqual(calls[0].properties, ['openFile'])
  assert.deepEqual(calls[0].filters, [{ name: 'Markdown, text, and Word (.docx)', extensions: ['md', 'txt', 'docx'] }])
  console.log('PASS: native Markdown, text, and Word chooser restricts files and returns the selected path')
} finally {
  if (app) await app.close()
  await rm(home, { recursive: true, force: true })
}
