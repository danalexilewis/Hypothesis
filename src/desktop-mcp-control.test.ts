import { afterEach, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { createServer, type Server } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { mcpControl } = createRequire(import.meta.url)('../tools/desktop/mcp-control.cjs')
const dirs: string[] = []
const servers: Server[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.listening ? new Promise<void>(resolve => server.close(() => resolve())) : undefined))
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('desktop agent service control', () => {
  it('reports a port conflict and can retry without taking over the other service', async () => {
    const state = await mkdtemp(path.join(tmpdir(), 'hypothesis-mcp-conflict-'))
    dirs.push(state)
    const occupied = createServer((_request, response) => response.end('other service'))
    servers.push(occupied)
    await new Promise<void>(resolve => occupied.listen(0, '127.0.0.1', resolve))
    const address = occupied.address()
    if (!address || typeof address === 'string') throw Error('No port')
    const control = mcpControl(async () => {
      const server = createServer()
      servers.push(server)
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(address.port, '127.0.0.1', resolve) })
      return server
    }, state, state, address.port)
    expect(await control.init()).toMatchObject({ state: 'error', detail: `Port ${address.port} is already in use.` })
    expect(await (await fetch(`http://127.0.0.1:${address.port}`)).text()).toBe('other service')
  })
  it('starts, authenticates health, stops and remembers the preference', async () => {
    const state = await mkdtemp(path.join(tmpdir(), 'hypothesis-mcp-control-'))
    dirs.push(state)
    await writeFile(path.join(state, 'mcp-token'), 'secret\n')
    const listener = createServer()
    await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve))
    const address = listener.address()
    if (!address || typeof address === 'string') throw Error('No port')
    const port = address.port
    await new Promise<void>(resolve => listener.close(() => resolve()))
    const start = async () => {
      const server = createServer((request, response) => {
        if (request.headers.authorization !== 'Bearer secret') return response.writeHead(401).end()
        response.end(JSON.stringify({ result: { serverInfo: { name: 'hypothesis' } } }))
      })
      servers.push(server)
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve) })
      return server
    }
    const control = mcpControl(start, state, state, port)
    expect(await control.init()).toEqual({ state: 'healthy' })
    expect(await control.set(false)).toEqual({ state: 'disabled' })
    expect(JSON.parse(await readFile(path.join(state, 'mcp-enabled.json'), 'utf8'))).toEqual({ enabled: false })
    expect(await mcpControl(start, state, state, port).init()).toEqual({ state: 'disabled' })
    expect(await control.set(true)).toEqual({ state: 'healthy' })
  })
})

it('matches pointer answers to requests and gives up when the window is silent', async () => {
  const { EventEmitter } = await import('node:events')
  const { windowPointer } = createRequire(import.meta.url)('../tools/desktop/mcp-control.cjs')
  const sent: { id: number; name: string }[] = []
  const child = Object.assign(new EventEmitter(), { send: (message: { id: number; name: string }) => sent.push(message) })
  const ask = windowPointer(child, 50)
  const first = ask('lookAtScreen', {})
  const second = ask('usePointer', { do: 'say', say: 'Hello' })
  child.emit('message', { kind: 'pointer-result', id: sent[1].id, answer: { ok: true, result: 'second' } })
  expect(await second).toEqual({ ok: true, result: 'second' })
  expect(await first).toMatchObject({ ok: false })
})
