import { execFile } from 'node:child_process'
import { access, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { readJson, sha256, writeJson } from './paths'
import { loadRegistry, readRegistry, registryPath, runWatch, type Schedule } from './watch'

const exec = promisify(execFile)
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
export type SchedulerConfig = { enabled: boolean; enabledAt: string; lastOccurrence?: string; lastAttempt?: string; lastError?: string }
export type SchedulerEnvironment = { root: string; state: string; home: string; platform: NodeJS.Platform; uid: number; executable: string; cwd: string; electron: boolean }
export const schedulerConfigPath = (env: SchedulerEnvironment) => path.join(env.state, `scheduler-${sha256(env.root).slice(0, 16)}.json`)
export const schedulerLabel = (env: SchedulerEnvironment) => `org.hypothesis.watch.${sha256(env.root).slice(0, 16)}`
export const schedulerPlistPath = (env: SchedulerEnvironment) => path.join(env.home, 'Library', 'LaunchAgents', `${schedulerLabel(env)}.plist`)
export function schedulerEnvironment(root: string): SchedulerEnvironment {
  return { root: path.resolve(root), state: path.resolve(/* turbopackIgnore: true */ process.env.HYPOTHESIS_STATE_DIR ?? path.join(/* turbopackIgnore: true */ root, 'library')), home: homedir(), platform: process.platform, uid: process.getuid?.() ?? -1, executable: process.execPath, cwd: process.cwd(), electron: process.env.ELECTRON_RUN_AS_NODE === '1' }
}
const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
export function launchAgent(env: SchedulerEnvironment): string {
  const runner = env.electron ? path.join(env.cwd, 'scheduler.cjs') : path.join(env.cwd, 'tools/desktop/scheduler-runner.ts')
  const args = env.electron ? [env.executable, runner] : [env.executable, '--import', path.join(env.cwd, 'node_modules/tsx/dist/loader.mjs'), runner]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${schedulerLabel(env)}</string>\n<key>ProgramArguments</key><array>${args.map((arg) => `<string>${escapeXml(arg)}</string>`).join('')}</array>\n<key>EnvironmentVariables</key><dict><key>HYPOTHESIS_ROOT</key><string>${escapeXml(env.root)}</string><key>HYPOTHESIS_STATE_DIR</key><string>${escapeXml(env.state)}</string>${env.electron ? '<key>ELECTRON_RUN_AS_NODE</key><string>1</string>' : ''}</dict>\n<key>WorkingDirectory</key><string>${escapeXml(env.cwd)}</string>\n<key>RunAtLoad</key><true/><key>StartInterval</key><integer>300</integer>\n</dict></plist>\n`
}

/** Validate the schedule without discarding unknown registry fields or search metadata. */
export async function updateSchedule(root: string, schedule: unknown): Promise<void> {
  const file = registryPath(root)
  const raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
  const next = { ...raw, schedule }
  loadRegistry(next)
  await writeJson(file, next)
}

type Launchctl = (args: string[]) => Promise<void>
const launchctl: Launchctl = async (args) => { await exec('/bin/launchctl', args, { timeout: 15_000 }) }
export async function schedulerStatus(env: SchedulerEnvironment, call: Launchctl = launchctl) {
  const config = await readJson<SchedulerConfig | null>(schedulerConfigPath(env), null)
  if (env.platform !== 'darwin') return { available: false, enabled: false, active: false, config, message: 'Background scheduling is currently available on macOS only.' }
  if (!config?.enabled) return { available: true, enabled: false, active: false, config, message: 'Background searching is off.' }
  try {
    await call(['print', `gui/${env.uid}/${schedulerLabel(env)}`])
    return { available: true, enabled: true, active: true, config, message: 'Background searching is enabled.' }
  } catch {
    return { available: true, enabled: true, active: false, config, message: 'The background agent is not running. Turn it off and on to reconnect it.' }
  }
}
export async function setScheduler(env: SchedulerEnvironment, enabled: boolean, call: Launchctl = launchctl) {
  if (env.platform !== 'darwin' || env.uid < 0) throw new Error('Background scheduling is unavailable on this platform.')
  const configPath = schedulerConfigPath(env)
  const plist = schedulerPlistPath(env)
  const domain = `gui/${env.uid}`
  if (!enabled) {
    const old = await readJson<SchedulerConfig | null>(configPath, null)
    await writeJson(configPath, { ...old, enabled: false, enabledAt: old?.enabledAt ?? new Date().toISOString() })
    await call(['bootout', `${domain}/${schedulerLabel(env)}`]).catch(() => undefined)
    await rm(plist, { force: true })
    return schedulerStatus(env, call)
  }
  // Refuse activation if required executable files are absent. No shell interpolation is used.
  await readRegistry(env.root)
  await access(env.executable)
  await access(env.electron ? path.join(env.cwd, 'scheduler.cjs') : path.join(env.cwd, 'tools/desktop/scheduler-runner.ts'))
  if (!env.electron) await access(path.join(env.cwd, 'node_modules/tsx/dist/loader.mjs'))
  await mkdir(path.dirname(plist), { recursive: true })
  await mkdir(env.state, { recursive: true, mode: 0o700 })
  await writeJson(configPath, { enabled: true, enabledAt: new Date().toISOString() })
  await writeFile(plist, launchAgent(env), { mode: 0o600 })
  try { await call(['bootstrap', domain, plist]) }
  catch (error) {
    await writeJson(configPath, { enabled: false, enabledAt: new Date().toISOString() })
    await rm(plist, { force: true })
    throw error
  }
  return schedulerStatus(env, call)
}

/** Latest scheduled local occurrence, including the first valid minute after a DST gap. */
export function latestOccurrence(schedule: Schedule, now: Date): { key: string; at: Date } | null {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: schedule.timezone, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const local = (ms: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(ms).map(({ type, value }) => [type, value]))
    return { weekday: parts.weekday.toLowerCase(), date: `${parts.year}-${parts.month}-${parts.day}`, minute: Number(parts.hour) * 60 + Number(parts.minute) }
  }
  const targetDay = weekdays[['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(schedule.weekday)]
  const [hour, minute] = schedule.time.split(':').map(Number)
  const target = hour * 60 + minute
  const end = Math.floor(now.getTime() / 60000) * 60000
  for (let ms = end; ms >= end - 8 * 86400000; ms -= 60000) {
    const current = local(ms)
    if (current.weekday !== targetDay || current.minute < target) continue
    const previous = local(ms - 60000)
    if (current.minute === target || (previous.date === current.date && previous.minute < target)) return { key: current.date, at: new Date(ms) }
  }
  return null
}
export async function runScheduled(env: SchedulerEnvironment, now = new Date(), run = runWatch): Promise<void> {
  const configPath = schedulerConfigPath(env)
  const lock = `${configPath}.lock`
  await mkdir(env.state, { recursive: true, mode: 0o700 })
  try { await mkdir(lock) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const age = Date.now() - (await stat(lock)).mtimeMs
    if (age < 3600000) return
    await rm(lock, { recursive: true, force: true })
    try { await mkdir(lock) } catch { return }
  }
  try {
    const config = await readJson<SchedulerConfig | null>(configPath, null)
    if (!config?.enabled) return
    const registry = await readRegistry(env.root)
    const due = latestOccurrence(registry.schedule, now)
    if (!due || due.at.getTime() < Date.parse(config.enabledAt) || due.key === config.lastOccurrence) return
    let lastError: string | undefined
    try {
      const result = await run({ root: env.root, registry, now })
      if (result.searches.some((search) => !search.ok)) lastError = 'One or more searches failed. See the latest run for details.'
    } catch { lastError = 'The scheduled search could not run.' }
    // Respect a concurrent disable while the network request was in flight.
    const current = await readJson<SchedulerConfig | null>(configPath, null)
    if (current?.enabled && current.enabledAt === config.enabledAt) await writeJson(configPath, { ...current, lastOccurrence: due.key, lastAttempt: now.toISOString(), lastError })
  } finally { await rm(lock, { recursive: true, force: true }) }
}
