import { execFile } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { fingerprintContent } from './store'
import { indexStatusPath } from './paths'
import { resolveQmd } from './qmd'

const exec = promisify(execFile)
export type CheckState = 'ready' | 'missing' | 'broken' | 'unknown'
export interface DoctorCheck { name: string; state: CheckState; path?: string; version?: string; impact: string; nextStep: string }

async function command(name: string, executable: string, args: string[], impact: string, nextStep: string, validate?: (version: string) => boolean): Promise<DoctorCheck> {
  try {
    const { stdout, stderr } = await exec(executable, args, { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })
    const version = (stdout || stderr).trim().split('\n')[0] || undefined
    return { name, state: validate && (!version || !validate(version)) ? 'broken' : 'ready', path: executable, version, impact, nextStep }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { name, state: code === 'ENOENT' ? 'missing' : 'broken', path: executable, impact, nextStep }
  }
}

export async function doctor(root: string): Promise<DoctorCheck[]> {
  const qmd = resolveQmd()
  const python = process.env.HYPOTHESIS_LAYOUT_PYTHON ?? path.join(process.cwd(), 'tools', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
  const popplerHelp = process.platform === 'darwin' ? 'Install Poppler with brew install poppler.' : process.platform === 'linux' ? 'Install Poppler using your distribution package manager (for example sudo apt install poppler-utils).' : 'Install Poppler for Windows and add its bin directory to PATH, then restart.'
  const checks = await Promise.all([
    command('Node', process.execPath, ['--version'], 'The application requires Node.', 'Use Node 22.12 or newer.', v => {
      const [major, minor] = v.replace(/^v/, '').split('.').map(Number)
      return major > 22 || (major === 22 && minor >= 12)
    }),
    ...['pdftotext', 'pdfinfo'].map(name => command(name, name, ['-v'], 'PDF import requires Poppler.', popplerHelp)),
    command('Layout Python/PyMuPDF', python, ['-c', 'import fitz, pymupdf4llm; print(fitz.VersionBind)'], 'Some PDF layouts need the layout extractor.', 'Run npm run hypothesis -- setup, then retry import.'),
    command('QMD', qmd.command, qmd.args.concat('--version'), 'Library search requires QMD.', process.env.HYPOTHESIS_QMD_CLI ? 'Reinstall the desktop application or contact support.' : 'Run npm run hypothesis -- setup, then npm run hypothesis -- index.', v => /\b2\.9\.0\b/.test(v)),
  ])
  const qmdCheck = checks.find(check => check.name === 'QMD')
  if (qmdCheck && qmd.args.length) qmdCheck.path = qmd.args[0]
  const file = indexStatusPath(root)
  try {
    const status = JSON.parse(await readFile(file, 'utf8')) as { ok?: boolean; fingerprint?: string; lastIndexedAt?: string }
    const current = await fingerprintContent(root)
    const fresh = status.ok === true && !!status.lastIndexedAt && status.fingerprint === current
    let indexFiles = true
    if (process.env.HYPOTHESIS_STATE_DIR) {
      const state = process.env.HYPOTHESIS_STATE_DIR
      try { await Promise.all([access(path.join(state, 'cache/qmd/hypothesis.sqlite'), constants.R_OK), access(path.join(state, 'config/hypothesis.yml'), constants.R_OK)]) } catch { indexFiles = false }
    } else indexFiles = false // QMD may use a custom config; do not assert health without checking it.
    checks.push({ name: 'Index', state: fresh && indexFiles ? 'ready' : fresh && !process.env.HYPOTHESIS_STATE_DIR ? 'unknown' : 'broken', path: file, version: status.lastIndexedAt, impact: 'Search results may be stale or unavailable.', nextStep: 'Run hypothesis index to rebuild the local search index.' })
  } catch (error) {
    checks.push({ name: 'Index', state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unknown', path: file, impact: 'Search results may be unavailable.', nextStep: 'Run hypothesis index; check permissions if this state cannot be read.' })
  }
  if (process.env.HYPOTHESIS_QMD_CLI) {
    for (const check of checks) {
      if (['pdftotext', 'pdfinfo', 'Layout Python/PyMuPDF'].includes(check.name)) check.nextStep = 'Reinstall the desktop application or contact support.'
      if (check.name === 'Index') check.nextStep = 'Search the library to refresh the index.'
    }
  }
  checks.push({ name: 'MCP', state: 'unknown', impact: 'Agents may not be able to access the library.', nextStep: 'Check the desktop Agents menu or server startup output for MCP availability.' })
  return checks
}

export function formatDoctor(checks: DoctorCheck[]): string {
  return checks.map(c => `${c.name}: ${c.state}${c.path ? ` (${c.path})` : ''}${c.version ? ` — ${c.version}` : ''}${c.state === 'ready' ? '' : `\n  ${c.impact} ${c.nextStep}`}`).join('\n')
}
