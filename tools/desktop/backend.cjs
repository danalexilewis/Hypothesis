// Run in Electron's Node child. No HTTP endpoint is exposed to the renderer for MCP credentials.
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { randomBytes } = require('node:crypto')
const { startMcp } = require('./mcp.cjs')
const { mcpControl, windowPointer } = require('./mcp-control.cjs')

async function start() {
  const root = process.env.HYPOTHESIS_ROOT
  const state = process.env.HYPOTHESIS_STATE_DIR
  const windows = process.platform === 'win32'
  const bin = path.join(__dirname, 'poppler', windows ? 'Library/bin' : 'bin')
  for (const directory of [state, ...['Papers', 'library', 'content/references', 'content/notes', 'content/projects'].map(dir => path.join(root, dir))]) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  }
  // Keep search queries local. Never bundle a developer's editable registry.
  const registry = path.join(root, 'watch', 'registry.json')
  if (!fs.existsSync(registry)) {
    fs.mkdirSync(path.dirname(registry), { recursive: true, mode: 0o700 })
    const schedule = { weekday: 'sunday', time: '21:00', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
    fs.writeFileSync(registry, JSON.stringify({ schedule, searches: [] }, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  }
  fs.cpSync(path.join(__dirname, 'handbook'), path.join(root, 'content/handbook'), { recursive: true, force: false })
  Object.assign(process.env, {
    NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
    HYPOTHESIS_INBOX: path.join(root, 'Papers'),
    HYPOTHESIS_HANDBOOK_DIR: path.join(__dirname, 'handbook'),
    HYPOTHESIS_LAYOUT_DIR: __dirname,
    HYPOTHESIS_LAYOUT_PYTHON: path.join(__dirname, 'python', windows ? 'python.exe' : 'bin/python3.12'),
    PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1',
    HYPOTHESIS_QMD_CLI: path.join(__dirname, 'search/qmd/dist/cli/qmd.js'),
    QMD_CONFIG_DIR: path.join(state, 'config'),
    XDG_CACHE_HOME: path.join(state, 'cache'),
    PATH: bin + path.delimiter + process.env.PATH,
  })
  const checks = await require('./doctor.cjs').doctor(root)
  const warnings = checks.filter(check => check.state === 'missing' || check.state === 'broken')
  const config = require('./.next/required-server-files.json').config
  // Writing cached Help pages inside the signed application invalidates its signature.
  config.experimental.isrFlushToDisk = false
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(config)
  const next = require('next')({ dev: false, dir: __dirname, conf: config, hostname: '127.0.0.1' })
  await next.prepare()
  const handle = next.getRequestHandler()
  const secret = randomBytes(32).toString('hex')
  const server = http.createServer((request, response) => {
    if (request.headers['x-hypothesis-session'] !== secret) return response.writeHead(403).end()
    delete request.headers['x-hypothesis-session']
    handle(request, response).catch(() => response.end())
  })
  server.listen(0, '127.0.0.1')
  await require('node:events').once(server, 'listening')
  const control = mcpControl(startMcp, root, state, undefined, windowPointer())
  const health = await control.init()
  require('./devices.cjs').listenForDevices(handle, state)
  require('./research-pdf.cjs').listenForResearchPdfs(root)
  process.on('message', async message => {
    if (message?.kind !== 'mcp-control') return
    try {
      const result = message.action === 'set' ? await control.set(message.enabled) : await control.status()
      process.send?.({ kind: 'mcp-result', id: message.id, result })
    } catch { process.send?.({ kind: 'mcp-result', id: message.id, result: { state: 'error', detail: 'Could not update the agent service.' } }) }
  })
  process.send({ origin: 'http://127.0.0.1:' + server.address().port, secret, mcp: health.state === 'healthy', mcpHealth: health, warnings })
}

process.on('disconnect', () => process.exit())
start().catch(error => process.send({ error: error.message }, () => process.exit(1)))
