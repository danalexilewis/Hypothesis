// Exercise the development backend with a disposable library, including its session boundary.
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const directory = await mkdtemp(path.join(tmpdir(), 'hypothesis-dev-'))
const root = process.cwd()
const env = { ...process.env, HYPOTHESIS_ROOT: path.join(directory, 'library'), HYPOTHESIS_STATE_DIR: path.join(directory, 'state') }
delete env.ELECTRON_RUN_AS_NODE
delete env.HYPOTHESIS_QMD_CLI
const child = fork(path.join(root, 'tools/desktop/dev-backend.mts'), [], { cwd: root, env, execArgv: ['--import', 'tsx'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
const timer = setTimeout(() => child.kill(), 120_000)
try {
  const ready = await Promise.race([
    once(child, 'message').then(([message]) => message),
    once(child, 'exit').then(([code]) => { throw new Error(`Backend exited before startup: ${code}`) }),
  ])
  if (ready.error) throw new Error(ready.error)
  assert.equal((await fetch(ready.origin + '/hypothesis')).status, 403)
  const page = await fetch(ready.origin + '/hypothesis', { headers: { 'X-Hypothesis-Session': ready.secret } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Hypothesis/)
  console.log('PASS: development backend serves the app only with its session header')
} finally {
  clearTimeout(timer)
  if (child.exitCode === null && child.signalCode === null) {
    const stopped = once(child, 'exit')
    child.kill()
    await stopped
  }
  await rm(directory, { recursive: true, force: true })
}
