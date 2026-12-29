const fs = require('node:fs/promises')
const path = require('node:path')

// The renderer never sees the token. All lifecycle operations are serialized here.
function mcpControl(startMcp, root, state, port = 8787) {
  const preference = path.join(state, 'mcp-enabled.json')
  let server, enabled = true, error = '', queue = Promise.resolve()
  const serial = fn => {
    const next = queue.then(fn)
    queue = next.catch(() => {})
    return next
  }
  async function start() {
    if (server?.listening) return
    try {
      server = await startMcp(root, port)
      error = ''
      server.on('error', () => { error = 'The agent service stopped unexpectedly.' })
    } catch (cause) {
      server = undefined
      error = cause.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : 'The agent service could not start.'
    }
  }
  async function status() {
    if (!enabled) return { state: 'disabled' }
    if (!server?.listening) return { state: 'error', detail: error || 'The agent service is not running.' }
    try {
      const token = (await fs.readFile(path.join(state, 'mcp-token'), 'utf8')).trim()
      const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }), signal: AbortSignal.timeout(3000),
      })
      const data = await response.json()
      if (!response.ok || data.result?.serverInfo?.name !== 'hypothesis') throw Error('Unexpected response')
      return { state: 'healthy' }
    } catch { return { state: 'error', detail: 'The agent service is not responding.' } }
  }
  async function init() {
    try { enabled = JSON.parse(await fs.readFile(preference, 'utf8')).enabled !== false } catch (cause) {
      if (cause.code !== 'ENOENT' && !(cause instanceof SyntaxError)) throw cause
    }
    if (enabled) await start()
    return status()
  }
  async function set(value) {
    if (typeof value !== 'boolean') throw Error('Invalid agent service setting.')
    await fs.mkdir(state, { recursive: true, mode: 0o700 })
    const temp = preference + '.tmp'
    await fs.writeFile(temp, JSON.stringify({ enabled: value }) + '\n', { mode: 0o600 })
    await fs.rename(temp, preference)
    enabled = value
    if (enabled) await start()
    else if (server) { const old = server; server = undefined; await new Promise(resolve => old.close(resolve)) }
    return status()
  }
  return { init: () => serial(init), status: () => serial(status), set: value => serial(() => set(value)) }
}
module.exports = { mcpControl }
