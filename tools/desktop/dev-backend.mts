// Development counterpart of backend.cjs. Runs in a separate Node process.
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { cp, mkdir, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import next from 'next'
import { doctor, formatDoctor } from '../../src/core/doctor'
import { listenForResearchPdfs } from '../../src/core/research-pdf'
import { startMcp } from '../../src/mcp'
import { createRequire } from 'node:module'
const { mcpControl, windowPointer } = createRequire(import.meta.url)('./mcp-control.cjs')

async function start() {
  const source = process.cwd()
  const root = process.env.HYPOTHESIS_ROOT!
  const state = process.env.HYPOTHESIS_STATE_DIR!
  await Promise.all([state, ...['Papers', 'library', 'content/references', 'content/notes', 'content/projects'].map(name => path.join(root, name))]
    .map(dir => mkdir(dir, { recursive: true, mode: 0o700 })))
  await cp(path.join(source, 'content/handbook'), path.join(root, 'content/handbook'), { recursive: true, force: false })
  await mkdir(path.join(root, 'watch'), { recursive: true, mode: 0o700 })
  const schedule = { weekday: 'sunday', time: '21:00', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
  await writeFile(path.join(root, 'watch/registry.json'), JSON.stringify({ schedule, searches: [] }, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    .catch(error => { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error })
  Object.assign(process.env, {
    HYPOTHESIS_INBOX: path.join(root, 'Papers'),
    HYPOTHESIS_HANDBOOK_DIR: path.join(source, 'content/handbook'),
    HYPOTHESIS_LAYOUT_DIR: path.join(source, 'tools'),
    HYPOTHESIS_LAYOUT_PYTHON: path.join(source, 'tools/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
    QMD_CONFIG_DIR: path.join(state, 'config'),
    XDG_CACHE_HOME: path.join(state, 'cache'),
    NEXT_TELEMETRY_DISABLED: '1',
  })
  const warnings = (await doctor(root)).filter(check => check.state === 'missing' || check.state === 'broken')
  if (warnings.length) console.warn(`Hypothesis readiness warnings:\n${formatDoctor(warnings)}`)
  // Next attaches its live reload socket to this server, or else to whichever gets the first request.
  const server = http.createServer()
  const app = next({ dev: true, dir: source, hostname: '127.0.0.1', httpServer: server })
  await app.prepare()
  const handle = app.getRequestHandler()
  const upgrade = app.getUpgradeHandler()
  const secret = randomBytes(32).toString('hex')
  server.on('request', (request, response) => {
    if (request.headers['x-hypothesis-session'] !== secret) return response.writeHead(403).end()
    delete request.headers['x-hypothesis-session']
    void handle(request, response).catch(() => response.end())
  })
  server.on('upgrade', (request, socket, head) => {
    if (request.headers['x-hypothesis-session'] !== secret) return socket.destroy()
    delete request.headers['x-hypothesis-session']
    void upgrade(request, socket, head)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Development server did not open a TCP port.')
  const control = mcpControl(startMcp, root, state, undefined, windowPointer())
  const health = await control.init()
  createRequire(import.meta.url)('./devices.cjs').listenForDevices(handle, state, (request: http.IncomingMessage, socket: unknown, head: Buffer) => {
    request.headers['x-hypothesis-session'] = secret
    server.emit('upgrade', request, socket, head)
  })
  listenForResearchPdfs(root)
  if (health.state === 'error') console.warn(`MCP unavailable: ${health.detail}`)
  process.on('message', async message => {
    if (message?.kind !== 'mcp-control') return
    try {
      const result = message.action === 'set' ? await control.set(message.enabled) : await control.status()
      process.send?.({ kind: 'mcp-result', id: message.id, result })
    } catch { process.send?.({ kind: 'mcp-result', id: message.id, result: { state: 'error', detail: 'Could not update the agent service.' } }) }
  })
  process.send?.({ origin: `http://127.0.0.1:${address.port}`, secret, mcp: health.state === 'healthy', mcpHealth: health, warnings })
}

process.on('disconnect', () => process.exit())
start().catch(error => process.send?.({ error: error instanceof Error ? error.message : String(error) }, () => process.exit(1)))
