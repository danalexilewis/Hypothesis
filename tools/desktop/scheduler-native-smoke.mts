// Verify an isolated LaunchAgent using the packaged runtime and an empty search list.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { readJson, writeJson } from '../../src/core/paths'
import { schedulerConfigPath, schedulerLabel, schedulerPlistPath, setScheduler, type SchedulerConfig, type SchedulerEnvironment } from '../../src/core/scheduler'

if (process.platform !== 'darwin') {
  console.log('SKIP: native scheduler test requires macOS')
  process.exit(0)
}
const exec = promisify(execFile)
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-scheduler-native-'))
const root = path.join(home, 'library'), state = path.join(home, 'state')
const executable = path.resolve(process.env.HYPOTHESIS_SCHEDULER_APP || 'library/desktop-validation/Hypothesis-darwin-arm64/Hypothesis.app/Contents/MacOS/Hypothesis')
const runtime = path.resolve(path.dirname(executable), '../Resources/hypothesis')
const env: SchedulerEnvironment = { root, state, home, platform: 'darwin', uid: process.getuid!(), executable, cwd: runtime, electron: true }
const label = schedulerLabel(env)
const domain = `gui/${env.uid}/${label}`
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => Promise<boolean>, label: string) {
  const end = Date.now() + 20_000
  while (!(await check())) { if (Date.now() >= end) throw new Error(`Timed out waiting for ${label}`); await pause(100) }
}
try {
  await mkdir(path.join(root, 'watch'), { recursive: true })
  const due = new Date(Date.now() - 3 * 60_000)
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][due.getUTCDay()]
  const time = `${String(due.getUTCHours()).padStart(2, '0')}:${String(due.getUTCMinutes()).padStart(2, '0')}`
  await writeJson(path.join(root, 'watch/registry.json'), { schedule: { weekday, time, timezone: 'UTC' }, searches: [] })
  const enabled = await setScheduler(env, true)
  assert(enabled.enabled && enabled.active)
  // Let RunAtLoad finish before arranging a missed occurrence and requesting a run.
  await until(async () => {
    const result = await exec('/bin/launchctl', ['print', domain]).then(value => value.stdout).catch(() => '')
    return /runs = [1-9]/.test(result) && /state = not running/.test(result)
  }, 'the initial agent run')
  await writeJson(schedulerConfigPath(env), { enabled: true, enabledAt: new Date(due.getTime() - 60_000).toISOString() })
  await exec('/bin/launchctl', ['kickstart', domain], { timeout: 15_000 })
  await until(async () => Boolean((await readJson<SchedulerConfig | null>(schedulerConfigPath(env), null))?.lastAttempt), 'the catch-up run')
  const config = await readJson<SchedulerConfig | null>(schedulerConfigPath(env), null)
  assert(config?.lastOccurrence && !config.lastError)
  const latest = JSON.parse(await readFile(path.join(root, 'ingestion/latest.json'), 'utf8')) as { dir: string }
  const run = JSON.parse(await readFile(path.join(root, 'ingestion', latest.dir, 'run.json'), 'utf8')) as { searches: unknown[] }
  assert.deepEqual(run.searches, [])
  await setScheduler(env, false)
  const stillRegistered = await exec('/bin/launchctl', ['print', domain]).then(() => true, () => false)
  assert.equal(stillRegistered, false)
  await assert.rejects(readFile(schedulerPlistPath(env)))
  console.log('PASS: packaged macOS LaunchAgent activation, catch-up run and removal')
} finally {
  await setScheduler(env, false).catch(() => undefined)
  await rm(home, { recursive: true, force: true })
}
