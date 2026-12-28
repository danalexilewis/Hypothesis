const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell } = require('electron')
const { fork } = require('node:child_process')
const { mkdirSync, readFileSync } = require('node:fs')
const path = require('node:path')

const runtime = path.join(process.resourcesPath, 'hypothesis')
const testHome = process.env.HYPOTHESIS_TEST_HOME
if (testHome) {
  const profile = path.join(testHome, 'Profile')
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
}
const root = path.join(testHome || app.getPath('home'), 'Hypothesis Library')
const state = path.join(app.getPath('userData'), 'services')
let window, backend, quitting = false

function fail(error) {
  if (quitting) return
  quitting = true
  dialog.showErrorBox('Hypothesis could not start', error.message)
  app.quit()
}

function menu(mcp) {
  const folders = [
    ['Open Papers Folder', 'Papers'],
    ['Open Markdown Folder', 'content'],
    ['Open Library Folder', ''],
  ].map(([label, name]) => ({ label, click: () => shell.openPath(path.join(root, name)) }))
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Library', submenu: [...folders, { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'Navigate', submenu: [
      { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => window.webContents.navigationHistory.goBack() },
      { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => window.webContents.navigationHistory.goForward() },
    ] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { label: 'Agents', submenu: [
      { label: mcp ? 'MCP running on this computer' : 'MCP unavailable — port 8787 is in use', enabled: false },
      { label: 'Copy MCP URL', enabled: mcp, click: () => clipboard.writeText('http://127.0.0.1:8787/mcp') },
      { label: 'Copy Bearer Token', enabled: mcp, click: () => {
        const choice = dialog.showMessageBoxSync(window, {
          type: 'question', buttons: ['Cancel', 'Copy token'], defaultId: 0, cancelId: 0,
          message: 'Allow an agent to read your library?',
          detail: 'Anyone with this token on this computer can read studies, projects and search results. Paste it only into a trusted agent’s local secret settings.',
        })
        if (choice === 1) clipboard.writeText(readFileSync(path.join(state, 'mcp-token'), 'utf8').trim())
      } },
    ] },
  ]))
}

async function start() {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', HYPOTHESIS_ROOT: root, HYPOTHESIS_STATE_DIR: state }
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'XAI_API_KEY', 'HYPOTHESIS_SKIP_INDEX', 'HYPOTHESIS_BASE_PATH', 'PYTHONHOME', 'PYTHONPATH']) delete env[key]
  backend = fork(path.join(runtime, 'backend.cjs'), [], { cwd: runtime, env, windowsHide: true })
  backend.on('error', fail)
  backend.on('exit', () => fail(new Error('The local library service stopped. Reopen Hypothesis to restart it.')))
  const { origin, secret, mcp } = await new Promise((resolve, reject) => {
    backend.once('message', message => message.error ? reject(new Error(message.error)) : resolve(message))
  })
  menu(mcp)
  window = new BrowserWindow({
    width: 1220, height: 840, minWidth: 760, minHeight: 520, title: 'Hypothesis',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'library' },
  })
  const contents = window.webContents
  ipcMain.handle('hypothesis:open-papers', async event => {
    if (event.sender !== contents || event.senderFrame !== contents.mainFrame ||
        new URL(contents.getURL()).origin !== origin) return false
    return (await shell.openPath(path.join(root, 'Papers'))) === ''
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  contents.session.webRequest.onBeforeSendHeaders((details, callback) => {
    if (new URL(details.url).origin !== origin) return callback({ cancel: true })
    details.requestHeaders['X-Hypothesis-Session'] = secret
    callback({ requestHeaders: details.requestHeaders })
  })
  await window.loadURL(origin + '/hypothesis')
  if (testHome) console.log('Hypothesis window loaded', await contents.executeJavaScript('!!document.querySelector("input[name=q]")'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => {
    quitting = true
    backend?.kill()
  })
  app.whenReady().then(start).catch(fail)
}
