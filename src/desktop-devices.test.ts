import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http, { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'

const { decide, deviceAccess } = createRequire(import.meta.url)('../tools/desktop/devices.cjs')
const host = 'mac.example.ts.net', login = 'reader@example.org'
const ask = (url: string, method = 'GET', headers: object = {}) =>
  decide({ url, method, headers: { host, 'tailscale-user-login': login, origin: `https://${host}`, ...headers } }, host, login).status

it('allows reading and the few changes a person makes away from their desk', () => {
  for (const page of ['', '/', '/notes', '/references/a/b?q=1', '/todos', '/_next/static/a.js', '/pdfs/x', '/api/search?q=a', '/references/a%20b'])
    expect(ask('/hypothesis' + page), page).toBe(200)
  for (const route of ['notes', 'highlights', 'todos', 'evidence', 'markdown-copy', 'links'])
    expect(ask('/hypothesis/api/' + route, 'POST'), route).toBe(200)
  for (const page of ['import', 'settings', 'sharing?magnet=x', 'searches', 'settings.rsc', '%73ettings'])
    expect(ask('/hypothesis/' + page), page).toBe(303)
})

it('refuses other changes, other people and the public internet', () => {
  for (const route of ['discoveries', 'ingest', 'repair', 'reindex', 'torrents', 'peers', 'scheduler', 'pdf-preview', 'watches', 'notes/x'])
    expect(ask('/hypothesis/api/' + route, 'POST'), route).toBe(403)
  expect(ask('/hypothesis/notes', 'POST')).toBe(403)
  expect(ask('/hypothesis/api/notes', 'DELETE')).toBe(403)
  expect(ask('/hypothesis/api/peers')).toBe(403)
  expect(ask('/hypothesis/%61pi/peers')).toBe(403)
  for (const url of ['/mcp', '/hypothesisx', '/hypothesis/../mcp', '/hypothesis//api/peers', '/hypothesis/x/../api/peers', '/hypothesis/%2561pi/peers', '/hypothesis/%5capi', '/hypothesis/%'])
    expect(ask(url), url).toBe(404)
  const notes = '/hypothesis/api/notes'
  expect(ask(notes, 'POST', { origin: 'https://evil.example' })).toBe(403)
  expect(ask(notes, 'POST', { origin: undefined })).toBe(403)
  expect(ask(notes, 'GET', { host: '127.0.0.1:3312' })).toBe(403)
  expect(ask('/hypothesis', 'GET', { 'tailscale-user-login': 'guest@example.org' })).toBe(403)
  expect(ask('/hypothesis', 'GET', { 'tailscale-user-login': undefined })).toBe(403)
  expect(decide({ url: '/hypothesis', headers: {} }, undefined, undefined).status).toBe(403)
})

// A stand-in for the Tailscale command line.
let dir: string, servers: Server[]
const status = { BackendState: 'Running', Self: { DNSName: 'Mac.example.ts.net.', UserID: 7 }, User: { 7: { LoginName: login } } }
async function fake(body: object, serve = '') {
  const cli = path.join(dir, 'tailscale')
  await writeFile(cli, `#!/bin/sh\necho "$@" >> '${dir}/calls'\nif [ "$1" = status ]; then cat <<'END'\n${JSON.stringify(body)}\nEND\nelse\n:\n${serve}\nfi\n`)
  await chmod(cli, 0o755)
  process.env.HYPOTHESIS_TAILSCALE_CLI = cli
}
async function freePort() {
  const server = createServer()
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return port
}
// fetch does not allow a Host header.
const request = (port: number, url: string, headers: Record<string, string>) => new Promise<{ status?: number; body: string }>((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: url, headers, agent: false }, (response) => {
    let body = ''
    response.on('data', (chunk) => { body += chunk }).on('end', () => resolve({ status: response.statusCode, body }))
  }).on('error', reject)
})
const handle = async (incoming: http.IncomingMessage, response: http.ServerResponse) => { response.end(incoming.url) }
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'devices-')); servers = [] })
afterEach(async () => {
  delete process.env.HYPOTHESIS_TAILSCALE_CLI
  for (const server of servers) server.close()
  await rm(dir, { recursive: true, force: true })
})

it.skipIf(process.platform === 'win32')('turns on, comes back after a restart and removes only its own address', async () => {
  await fake(status)
  const port = await freePort()
  const first = deviceAccess(handle, dir, port)
  expect(await first.init()).toEqual({ state: 'off' })
  expect(await first.set(true)).toEqual({ state: 'on', url: `https://${host}/hypothesis`, login })
  const headers = { host, 'tailscale-user-login': login }
  expect(await request(port, '/hypothesis/?a=1', headers)).toEqual({ status: 200, body: '/hypothesis?a=1' })
  expect((await request(port, '/hypothesis', { host })).status).toBe(403)
  expect(await first.set(false)).toEqual({ state: 'off' })
  await expect(request(port, '/hypothesis', headers)).rejects.toThrow()
  expect((await readFile(path.join(dir, 'calls'), 'utf8')).trim().split('\n')).toEqual([
    'status --json',
    `serve --bg --yes --https=443 --set-path=/hypothesis http://127.0.0.1:${port}/hypothesis`,
    'serve --https=443 --set-path=/hypothesis off',
  ])
  await writeFile(path.join(dir, 'devices.json'), '{"enabled":true}')
  const second = deviceAccess(handle, dir, port)
  expect((await second.init()).state).toBe('on')
  await second.set(false)
})

it.skipIf(process.platform === 'win32')('explains what is missing and leaves nothing open', async () => {
  const port = await freePort()
  const access = deviceAccess(handle, dir, port)
  process.env.HYPOTHESIS_TAILSCALE_CLI = path.join(dir, 'missing')
  expect(await access.set(true)).toMatchObject({ state: 'error', detail: 'Tailscale could not be started.' })
  await fake({ BackendState: 'NeedsLogin' })
  expect(await access.set(true)).toMatchObject({ state: 'error', detail: expect.stringContaining('connect') })
  await fake(status, 'echo "Serve is not enabled. Visit:"; echo "https://login.tailscale.com/f/serve?node=abc"; exec sleep 30')
  expect(await access.set(true)).toMatchObject({ state: 'error', link: 'https://login.tailscale.com/f/serve?node=abc' })
  await expect(request(port, '/hypothesis', { host })).rejects.toThrow()
  const other = createServer()
  servers.push(other)
  await new Promise<void>((resolve) => other.listen(port, '127.0.0.1', resolve))
  await fake(status)
  expect(await access.set(true)).toEqual({ state: 'error', detail: `Port ${port} is already in use on this computer.` })
  await expect(readFile(path.join(dir, 'devices.json'))).rejects.toThrow()
})

it.skipIf(process.platform === 'win32')('keeps trying at start until Tailscale has connected', async () => {
  await fake({ BackendState: 'Starting' })
  await writeFile(path.join(dir, 'devices.json'), '{"enabled":true}')
  const access = deviceAccess(handle, dir, await freePort(), 50)
  expect((await access.init()).state).toBe('error')
  await fake(status)
  await expect.poll(async () => (await access.status()).state, { timeout: 5000 }).toBe('on')
  await access.set(false)
})
