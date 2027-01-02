// Access from the person's other devices. Tailscale Serve forwards HTTPS from their
// private network to a second loopback listener, which allows less than the window does.
const fs = require('node:fs/promises')
const { existsSync } = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { once } = require('node:events')

const PREFIX = '/hypothesis'
// Reading, and the few changes a person makes away from their desk.
const reads = ['search', 'docs-search', 'notebook-search', 'reference-search', 'reference', 'graph', 'status', 'discoveries']
const writes = ['notes', 'highlights', 'todos', 'evidence', 'markdown-copy', 'links']
// These pages control this computer or the network.
const deskOnly = /^\/(import|settings|sharing|searches)(\/|\.|$)/
const ELSEWHERE = 'Do this on the computer that holds your library.'

function decide({ method = 'GET', url = '/', headers }, host, login) {
  // Serve adds the login of the calling device and removes any the caller sent.
  // Funnel traffic from the public internet never has one.
  if (!host || !login || headers.host !== host || headers['tailscale-user-login'] !== login) return { status: 403 }
  // Refuse any path the app might read differently from this check.
  let pathname
  try { pathname = decodeURIComponent(url.split('?')[0]) } catch { return { status: 404 } }
  if (/[\\%]/.test(pathname) || path.posix.normalize(pathname) !== pathname) return { status: 404 }
  if (pathname !== PREFIX && !pathname.startsWith(PREFIX + '/')) return { status: 404 }
  const page = pathname.slice(PREFIX.length)
  const api = /^\/api(?:\/(.*))?$/.exec(page)
  const reading = method === 'GET' || method === 'HEAD'
  if (api) {
    if (reading) return { status: reads.includes(api[1]) ? 200 : 403 }
    let sameOrigin = false
    try { sameOrigin = new URL(headers.origin).host === host } catch { /* No origin. */ }
    return { status: method === 'POST' && sameOrigin && writes.includes(api[1]) ? 200 : 403 }
  }
  if (!reading) return { status: 403 }
  return deskOnly.test(page) ? { status: 303, location: PREFIX } : { status: 200 }
}

function findCli() {
  const names = process.platform === 'win32' ? ['C:\\Program Files\\Tailscale\\tailscale.exe']
    : ['/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/usr/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']
  return process.env.HYPOTHESIS_TAILSCALE_CLI || names.find(existsSync)
}

class DeviceError extends Error {
  constructor(message, link) { super(message); this.link = link }
}

function tailscale(args, patience = 20_000) {
  const cli = findCli()
  if (!cli) return Promise.reject(new DeviceError('Install Tailscale on this computer and sign in, then try again.', 'https://tailscale.com/download'))
  return new Promise((resolve, reject) => {
    // The macOS app is also its own command line when this is set.
    const child = spawn(cli, args, { env: { ...process.env, TAILSCALE_BE_CLI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let out = '', all = ''
    const fail = (message, link) => { clearTimeout(timer); child.kill(); reject(new DeviceError(message, link)) }
    const timer = setTimeout(() => fail('Tailscale did not respond. Check that it is open and connected.'), patience)
    const read = (chunk) => {
      all += chunk
      // Serve waits here until the person turns it on for their network.
      const link = /https:\/\/login\.tailscale\.com\/\S+/.exec(all)?.[0]
      if (args[0] === 'serve' && link && /\s$/.test(all)) fail('Tailscale needs you to turn on Serve for your network. Open the link, then try again.', link)
    }
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; read(chunk) })
    child.stderr.setEncoding('utf8').on('data', read)
    child.on('error', () => fail('Tailscale could not be started.'))
    child.on('close', code => code ? fail('Tailscale could not complete this. Check that it is open and connected.') : (clearTimeout(timer), resolve(out)))
  })
}

function deviceAccess(handle, state, port = 3312, retry = 60_000, upgrade) {
  const preference = path.join(state, 'devices.json')
  const mount = ['--https=443', '--set-path=' + PREFIX]
  let server, host, login, current = { state: 'off' }, queue = Promise.resolve(), timer
  const sockets = new Set()
  const serial = fn => {
    const next = queue.then(fn)
    queue = next.catch(() => {})
    return next
  }
  async function close() {
    const old = server
    server = host = login = undefined
    if (!old) return
    for (const socket of sockets) socket.destroy()
    await new Promise(resolve => old.close(resolve))
  }
  async function open() {
    try {
      const status = JSON.parse(await tailscale(['status', '--json']))
      if (status.BackendState !== 'Running') throw new DeviceError('Open Tailscale on this computer and connect, then try again.')
      const name = status.Self?.DNSName?.replace(/\.$/, '').toLowerCase()
      const user = status.User?.[status.Self?.UserID]?.LoginName
      if (!name) throw new DeviceError('Turn on MagicDNS in Tailscale, then try again.', 'https://login.tailscale.com/admin/dns')
      if (!user || status.Self.Tags?.length) throw new DeviceError('Sign in to Tailscale on this computer as yourself, without a device tag.')
      await close()
      const next = http.createServer((request, response) => {
        const answer = decide(request, host, login)
        if (answer.location) return response.writeHead(303, { location: answer.location }).end()
        if (answer.status !== 200) {
          request.resume()
          return response.writeHead(answer.status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ message: ELSEWHERE }))
        }
        // Next redirects a trailing slash, which Serve can add at its mount point.
        request.url = request.url.replace(/^([^?]+?)\/+(\?|$)/, '$1$2')
        Promise.resolve(handle(request, response)).catch(() => response.end())
      })
      next.on('connection', socket => sockets.add(socket.on('close', () => sockets.delete(socket))))
      // Next's development page waits for this socket. The packaged app has none.
      if (upgrade) next.on('upgrade', (request, socket, head) => {
        if (decide(request, host, login).status !== 200 || !request.url.startsWith(PREFIX + '/_next/')) return socket.destroy()
        void upgrade(request, socket, head)
      })
      next.listen(port, '127.0.0.1')
      await once(next, 'listening')
      server = next
      host = name
      login = user
      await tailscale(['serve', '--bg', '--yes', ...mount, `http://127.0.0.1:${port}${PREFIX}`])
      current = { state: 'on', url: `https://${name}${PREFIX}`, login: user }
    } catch (error) {
      await close()
      current = {
        state: 'error',
        detail: error instanceof DeviceError ? error.message
          : error.code === 'EADDRINUSE' ? `Port ${port} is already in use on this computer.` : 'Access could not be turned on. Check Tailscale and try again.',
        ...(error.link && { link: error.link }),
      }
    }
    return current
  }
  async function remember(enabled) {
    await fs.mkdir(state, { recursive: true, mode: 0o700 })
    await fs.writeFile(preference, JSON.stringify({ enabled }) + '\n', { mode: 0o600 })
  }
  async function set(enabled) {
    if (typeof enabled !== 'boolean') throw Error('Invalid setting')
    clearTimeout(timer)
    if (enabled) {
      const result = await open()
      if (result.state === 'on') await remember(true)
      return result
    }
    // Closing the listener ends access even when Tailscale cannot be reached.
    await close()
    await remember(false)
    current = { state: 'off' }
    await tailscale(['serve', ...mount, 'off']).catch(() => {
      current = { state: 'off', detail: 'Access is off. The old address may stay listed in Tailscale.' }
    })
    return current
  }
  async function init() {
    const saved = await fs.readFile(preference, 'utf8').then(JSON.parse).catch(() => null)
    if (saved?.enabled !== true) return current
    // Tailscale may still be connecting after this computer starts.
    if ((await open()).state !== 'on') (timer = setTimeout(() => void serial(init), retry)).unref()
    return current
  }
  return { init: () => serial(init), status: () => serial(async () => current), set: value => serial(() => set(value)) }
}

// Backend child.
function listenForDevices(handle, state, upgrade) {
  const access = deviceAccess(handle, state, undefined, undefined, upgrade)
  void access.init().catch(() => undefined)
  process.on('message', async message => {
    if (message?.kind !== 'devices') return
    const result = await (message.action === 'set' ? access.set(message.enabled) : access.status())
      .catch(() => ({ state: 'error', detail: 'Access could not be changed. Try again.' }))
    process.send?.({ kind: 'devices-result', id: message.id, result })
  })
}

// Electron's main process.
function registerDevices({ ipcMain, backend, trusted, clipboard, shell }) {
  let last = 0
  const ask = (action, enabled) => new Promise(resolve => {
    const id = ++last
    const finish = result => { clearTimeout(timer); backend.off('message', receive); resolve(result) }
    const receive = message => { if (message?.kind === 'devices-result' && message.id === id) finish(message.result) }
    const timer = setTimeout(() => finish({ state: 'error', detail: 'The library did not respond. Try again.' }), 60_000)
    backend.on('message', receive)
    backend.send({ kind: 'devices', id, action, enabled }, error => {
      if (error) finish({ state: 'error', detail: 'The library is unavailable.' })
    })
  })
  ipcMain.handle('hypothesis:devices', async (event, action, enabled) => {
    if (!trusted(event)) return { state: 'error', detail: 'This action is unavailable.' }
    if (action === 'set' && typeof enabled === 'boolean') return ask('set', enabled)
    const status = await ask('status')
    if (action === 'copy' && status.url) clipboard.writeText(status.url)
    if (action === 'help' && status.link) void shell.openExternal(status.link)
    return status
  })
}
module.exports = { decide, deviceAccess, listenForDevices, registerDevices }
