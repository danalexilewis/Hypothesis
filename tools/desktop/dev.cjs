// Launch the same Electron shell as the packaged app, with a development backend.
const { spawn } = require('node:child_process')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const env = {
  ...process.env,
  HYPOTHESIS_DESKTOP_DEV: '1',
  HYPOTHESIS_DEV_NODE: process.execPath,
  HYPOTHESIS_DEV_HOME: path.resolve(process.env.HYPOTHESIS_DEV_HOME || path.join(root, 'library', 'desktop-dev')),
}
delete env.ELECTRON_RUN_AS_NODE
console.log(`Electron development library: ${path.join(env.HYPOTHESIS_TEST_HOME || env.HYPOTHESIS_DEV_HOME, 'Hypothesis Library')}`)
console.log('Close the window or press Ctrl-C to stop the app. Run npm run dev:web for browser development.')
const child = spawn(require('electron'), [path.join(__dirname, 'main.cjs')], { cwd: root, env, stdio: 'inherit' })
child.on('error', error => {
  console.error(`Could not start Electron: ${error.message}`)
  process.exitCode = 1
})
child.on('exit', (code, signal) => { process.exitCode = signal ? 1 : (code ?? 1) })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
