import { mkdtemp, mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { launchAgent, latestOccurrence, runScheduled, schedulerConfigPath, schedulerLabel, schedulerPlistPath, schedulerStatus, setScheduler, updateSchedule, type SchedulerEnvironment } from './scheduler'
import { readJson, writeJson } from './paths'
import { readRegistry, type RunResult } from './watch'

const schedule = { weekday: 'sunday', time: '21:00', timezone: 'Pacific/Auckland' } as const
async function fixture(): Promise<SchedulerEnvironment> {
  const dir = await mkdtemp(path.join(tmpdir(), 'scheduler & spaces '))
  const root = path.join(dir, 'My library')
  const state = path.join(dir, 'state')
  await mkdir(path.join(root, 'watch'), { recursive: true })
  await writeJson(path.join(root, 'watch/registry.json'), { schedule, searches: [{ id: 'keep', kind: 'pubmed', query: 'example', retmax: 10, reldate: 8, enabled: true }] })
  return { root, state, home: dir, platform: 'darwin', uid: 501, executable: process.execPath, cwd: process.cwd(), electron: false }
}
describe('background scheduling', () => {
  it('installs and removes only the requested user agent using arguments, preserving the registry', async () => {
    const env = await fixture()
    const commands: string[][] = []
    const call = async (args: string[]) => { commands.push(args) }
    const registry = await readFile(path.join(env.root, 'watch/registry.json'), 'utf8')
    const status = await setScheduler(env, true, call)
    expect(status.enabled && status.active).toBe(true)
    expect(commands[0]).toEqual(['bootstrap', 'gui/501', schedulerPlistPath(env)])
    const plist = await readFile(schedulerPlistPath(env), 'utf8')
    expect(plist).toContain('&amp; spaces')
    expect(plist).toContain('<key>StartInterval</key><integer>300</integer>')
    expect(plist).toContain('scheduler-runner.ts')
    expect(await readFile(path.join(env.root, 'watch/registry.json'), 'utf8')).toBe(registry)
    await setScheduler(env, false, call)
    expect(commands).toContainEqual(['bootout', `gui/501/${schedulerLabel(env)}`])
    expect((await schedulerStatus(env, call)).enabled).toBe(false)
    await expect(readFile(schedulerPlistPath(env))).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('reports unsupported systems and does not activate after bootstrap fails', async () => {
    const env = await fixture()
    expect((await schedulerStatus({ ...env, platform: 'linux' })).available).toBe(false)
    await expect(setScheduler(env, true, async () => { throw new Error('not loaded') })).rejects.toThrow('not loaded')
    expect((await schedulerStatus(env, async () => {})).enabled).toBe(false)
  })
  it('resolves timezones, skipped DST minutes, and fall-back repeated times', () => {
    expect(latestOccurrence(schedule, new Date('2026-12-27T08:05:00Z'))?.at.toISOString()).toBe('2026-12-27T08:00:00.000Z')
    const gap = { weekday: 'sunday', time: '02:30', timezone: 'America/New_York' } as const
    expect(latestOccurrence(gap, new Date('2026-03-08T07:10:00Z'))?.at.toISOString()).toBe('2026-03-08T07:00:00.000Z')
    const repeated = { ...gap, time: '01:30' }
    expect(latestOccurrence(repeated, new Date('2026-11-01T06:40:00Z'))?.key).toBe('2026-11-01')
  })
  it('catches up once, skips already attempted occurrences and respects enable time', async () => {
    const env = await fixture()
    await writeJson(schedulerConfigPath(env), { enabled: true, enabledAt: '2026-12-20T00:00:00Z' })
    let calls = 0
    const run = async (): Promise<RunResult> => { calls++; return { dir: '', stamp: '', startedAt: '', finishedAt: '', searches: [] } }
    await runScheduled(env, new Date('2026-12-29T01:00:00Z'), run)
    await runScheduled(env, new Date('2026-12-29T01:05:00Z'), run)
    expect(calls).toBe(1)
    expect((await readJson<{ lastOccurrence: string }>(schedulerConfigPath(env), { lastOccurrence: '' })).lastOccurrence).toBe('2026-12-27')
    await writeJson(schedulerConfigPath(env), { enabled: true, enabledAt: '2026-12-28T00:00:00Z' })
    await runScheduled(env, new Date('2026-12-29T01:10:00Z'), run)
    expect(calls).toBe(1)
    expect((await readRegistry(env.root)).searches[0].id).toBe('keep')
  })
  it('preserves custom registry fields when changing the schedule', async () => {
    const env = await fixture()
    const file = path.join(env.root, 'watch/registry.json')
    const raw = JSON.parse(await readFile(file, 'utf8'))
    raw.custom = 'keep'; raw.searches[0].custom = 'also keep'
    await writeJson(file, raw)
    await updateSchedule(env.root, { ...schedule, time: '22:00' })
    const saved = JSON.parse(await readFile(file, 'utf8'))
    expect(saved.custom).toBe('keep')
    expect(saved.searches[0].custom).toBe('also keep')
    expect(saved.schedule.time).toBe('22:00')
  })
  it('generates packaged arguments without shell parsing', async () => {
    const env = { ...await fixture(), electron: true, cwd: '/Applications/Hypothesis & Co.app/Contents/Resources/hypothesis' }
    const plist = launchAgent(env)
    expect(plist).toContain('ELECTRON_RUN_AS_NODE')
    expect(plist).toContain('Hypothesis &amp; Co.app')
    expect(plist).toContain('scheduler.cjs')
    expect(plist).not.toContain('--import')
  })
})
