const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell } = require('electron')
const { fork } = require('node:child_process')
const { mkdirSync, readFileSync } = require('node:fs')
const path = require('node:path')
const { openVerifiedPdf, removeOldOpenedPdfs } = require('./open-pdf.cjs')

const { articleEvents, destination, registerProtocol } = require('./article-links.cjs')
const handleArticles = articleEvents(app, process.argv.slice(1))
const development = !app.isPackaged && process.env.HYPOTHESIS_DESKTOP_DEV === '1'
const { openVerifiedSource, removeOldOpenedSources } = require(development ? '../../src/core/open-source.cjs' : './open-source.cjs')
if (development) app.setName('Hypothesis Dev')
const runtime = path.join(process.resourcesPath, 'hypothesis')
const testHome = process.env.HYPOTHESIS_TEST_HOME || (development ? process.env.HYPOTHESIS_DEV_HOME : undefined)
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
  if (development) console.error(`Hypothesis could not start: ${error.message}`)
  dialog.showErrorBox('Hypothesis could not start', error.message)
  app.quit()
}

function menu(health) {
  const mcp = health.state === 'healthy'
  const description = mcp ? 'MCP running on this computer' : health.state === 'disabled'
    ? 'MCP is off' : `MCP unavailable — ${health.detail || 'check the agent indicator'}`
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
      { label: description, enabled: false },
      { label: 'Copy MCP URL', enabled: mcp, click: () => clipboard.writeText('http://127.0.0.1:8787/mcp') },
      { label: 'Copy Bearer Token', enabled: mcp, click: () => {
        const choice = dialog.showMessageBoxSync(window, {
          type: 'question', buttons: ['Cancel', 'Copy token'], defaultId: 0, cancelId: 0,
          message: 'Allow an agent to read your library?',
          detail: 'Anyone with this token on this computer can read studies, notes and search results, and suggest abstracts for you to review. Paste it only into a trusted agent’s local secret settings.',
        })
        if (choice === 1) clipboard.writeText(readFileSync(path.join(state, 'mcp-token'), 'utf8').trim())
      } },
    ] },
  ]))
}

async function start() {
  if (app.isPackaged && !testHome) {
    try { registerProtocol(app) } catch { console.warn('Article link registration unavailable.') }
  }
  void removeOldOpenedPdfs(state).catch(() => undefined)
  void removeOldOpenedSources(state).catch(() => undefined)
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', HYPOTHESIS_ROOT: root, HYPOTHESIS_STATE_DIR: state }
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'XAI_API_KEY', 'HYPOTHESIS_SKIP_INDEX', 'HYPOTHESIS_BASE_PATH', 'PYTHONHOME', 'PYTHONPATH']) delete env[key]
  const source = path.resolve(__dirname, '../..')
  if (development) delete env.ELECTRON_RUN_AS_NODE
  backend = fork(development ? path.join(__dirname, 'dev-backend.mts') : path.join(runtime, 'backend.cjs'), [], {
    cwd: development ? source : runtime,
    env,
    ...(development ? { execPath: process.env.HYPOTHESIS_DEV_NODE, execArgv: ['--import', 'tsx'] } : {}),
    windowsHide: true,
  })
  backend.on('error', fail)
  backend.on('exit', () => fail(new Error('The local library service stopped. Reopen Hypothesis to restart it.')))
  const { origin, secret, mcpHealth, warnings = [] } = await new Promise((resolve, reject) => {
    backend.once('exit', () => reject(new Error('The local library service stopped before it was ready.')))
    backend.once('message', message => message.error ? reject(new Error(message.error)) : resolve(message))
  })
  menu(mcpHealth || { state: 'error' })
  window = new BrowserWindow({
    width: 1220, height: 840, minWidth: 760, minHeight: 520, title: 'Hypothesis',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, partition: 'library' },
  })
  const contents = window.webContents
  let requestId = 0
  const trusted = event => event.sender === contents && event.senderFrame === contents.mainFrame &&
    new URL(contents.getURL()).origin === origin
  require('./research/bridge.cjs').registerResearch({
    ipcMain, backend, trusted, safeStorage: require('electron').safeStorage, dir: path.join(state, 'research'),
  })
  require('./research/library-link.cjs').registerLibraryLink({ ipcMain, trusted, state })
  require('./devices.cjs').registerDevices({ ipcMain, backend, trusted, clipboard, shell })
  function requestMcp(action, enabled) {
    return new Promise(resolve => {
      const id = ++requestId
      const timer = setTimeout(() => finish({ state: 'error', detail: 'The agent service did not respond.' }), 5000)
      function finish(result) {
        clearTimeout(timer)
        backend.off('message', receive)
        resolve(result)
      }
      function receive(message) {
        if (message?.kind !== 'mcp-result' || message.id !== id) return
        menu(message.result)
        finish(message.result)
      }
      backend.on('message', receive)
      backend.send({ kind: 'mcp-control', id, action, enabled }, error => {
        if (error) finish({ state: 'error', detail: 'The agent service is unavailable.' })
      })
    })
  }
  backend.on('message', message => {
    if (message?.kind !== 'pointer') return
    if (window.isDestroyed()) return
    if (message.name === 'usePointer') {
      // It has to be seen, but the person may be typing elsewhere, so it does not take the keyboard.
      if (window.isMinimized()) window.restore()
      window.showInactive()
      window.moveTop()
    }
    contents.send('hypothesis:pointer', message.id, message.name, message.input)
  })
  ipcMain.on('hypothesis:pointer-done', (event, id, answer) => {
    if (trusted(event)) backend.send({ kind: 'pointer-result', id, answer })
  })
  ipcMain.handle('hypothesis:mcp-status', event => trusted(event) ? requestMcp('status') : { state: 'unavailable' })
  ipcMain.handle('hypothesis:mcp-set', (event, enabled) => trusted(event) && typeof enabled === 'boolean'
    ? requestMcp('set', enabled) : { state: 'unavailable' })
  ipcMain.handle('hypothesis:open-papers', async event => {
    if (!trusted(event)) return false
    return (await shell.openPath(path.join(root, 'Papers'))) === ''
  })
  ipcMain.handle('hypothesis:choose-pdf', async event => {
    if (!trusted(event)) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a paper', properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    return result.canceled ? null : result.filePaths[0] || null
  })
  ipcMain.handle('hypothesis:choose-text', async event => {
    if (!trusted(event)) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose Markdown, text, or Word (.docx)', properties: ['openFile'], filters: [{ name: 'Markdown, text, and Word (.docx)', extensions: ['md', 'txt', 'docx'] }],
    })
    return result.canceled ? null : result.filePaths[0] || null
  })
  ipcMain.handle('hypothesis:choose-folder', async event => {
    if (!trusted(event)) return null
    const result = await dialog.showOpenDialog(window, { title: 'Choose a downloads folder', properties: ['openDirectory'] })
    return result.canceled ? null : result.filePaths[0] || null
  })
  ipcMain.handle('hypothesis:open-pdf', (event, id) => trusted(event)
    ? openVerifiedPdf(root, state, id, file => shell.openPath(file))
    : { ok: false, message: 'This action is unavailable.' })
  ipcMain.handle('hypothesis:open-source', (event, id) => trusted(event)
    ? openVerifiedSource(root, state, id, file => shell.openPath(file))
    : { ok: false, message: 'This action is unavailable.' })
  contents.setWindowOpenHandler(({ url }) => {
    try {
      const target = new URL(url)
      if (target.origin !== origin && (target.protocol === 'https:' || target.protocol === 'http:')) void shell.openExternal(target.href)
    } catch { /* Invalid addresses stay inside the app. */ }
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  contents.session.webRequest.onBeforeSendHeaders((details, callback) => {
    const target = new URL(details.url)
    // Development HMR uses a WebSocket to the same loopback origin.
    if (target.protocol === 'ws:') target.protocol = 'http:'
    else if (target.protocol === 'wss:') target.protocol = 'https:'
    if (target.origin !== origin) return callback({ cancel: true })
    details.requestHeaders['X-Hypothesis-Session'] = secret
    callback({ requestHeaders: details.requestHeaders })
  })
  await window.loadURL(origin + '/hypothesis')
  handleArticles(async link => {
    try {
      const target = await destination(origin, secret, link)
      if (quitting || window.isDestroyed()) return
      if (window.isMinimized()) window.restore()
      window.show()
      await window.loadURL(target)
    } catch {
      if (!quitting && !window.isDestroyed()) void dialog.showMessageBox(window, {
        type: 'warning', message: 'Could not open this article link.',
        detail: 'Check the identifier or paste the link into Findings to try again.',
      })
    }
  })
  if (warnings.length) {
    void dialog.showMessageBox(window, { type: 'warning', title: 'Library readiness', message: 'Some library features need attention.', detail: warnings.map(check => `${check.name}: ${check.impact} ${check.nextStep}`).join('\n\n'), buttons: ['OK'] })
  }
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
