import { spawn } from 'node:child_process'
import path from 'node:path'
import { doctor, formatDoctor } from './doctor'

function run(command: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', windowsHide: true })
    child.on('error', reject)
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)))
  })
}

/** Explicit source setup. Installs only in this checkout; does not index or alter library data. */
export async function setup(root: string): Promise<void> {
  if (process.env.HYPOTHESIS_QMD_CLI) {
    console.log('Packaged runtime: validating bundled resources; no installation will be attempted.')
    console.log(formatDoctor(await doctor(root)))
    return
  }
  const source = process.cwd()
  const before = await doctor(root)
  const qmd = before.find(c => c.name === 'QMD')!
  const python = before.find(c => c.name === 'Layout Python/PyMuPDF')!
  const failures: string[] = []
  if (qmd.state !== 'ready') {
    try { await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--prefix', path.join(source, 'tools/.qmd'), '--no-save', '--package-lock=false', '--no-audit', '--no-fund', '@tobilu/qmd@2.9.0'], source) }
    catch { failures.push('QMD installation failed. Check Node, npm and network access; retry npm run hypothesis -- setup.') }
  }
  if (python.state !== 'ready') {
    const venv = path.join(source, 'tools', '.venv')
    const bin = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
    try {
      await run(process.platform === 'win32' ? 'python' : 'python3', ['-m', 'venv', venv], source)
      await run(bin, ['-m', 'pip', 'install', '-r', path.join(source, 'tools/desktop/requirements.txt')], source)
    } catch { failures.push('Layout setup failed. Install Python 3 with venv and pip, check network access, then retry npm run hypothesis -- setup.') }
  }
  console.log(formatDoctor(await doctor(root)))
  for (const failure of failures) console.error(failure)
  if (failures.length) process.exitCode = 1
}
