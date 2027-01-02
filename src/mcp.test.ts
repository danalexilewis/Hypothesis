import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readDiscoveries } from './core/discoveries'
import { ensureMcpToken, startMcp } from './mcp'

describe('local MCP transport', () => {
  let dir: string
  let server: Server
  let url: string
  let authorization: string

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-mcp-'))
    const root = path.join(dir, 'library')
    vi.stubEnv('HYPOTHESIS_STATE_DIR', path.join(dir, 'profile'))
    server = await startMcp(root, 0)
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/mcp'
    authorization = 'Bearer ' + await ensureMcpToken(root)
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })

  function post(message: unknown, headers: Record<string, string> = { authorization }) {
    return fetch(url, { method: 'POST', headers, body: JSON.stringify(message) })
  }

  it('keeps credentials in app state and rejects requests from browsers and anonymous clients', async () => {
    const file = path.join(dir, 'profile', 'mcp-token')
    expect('Bearer ' + (await readFile(file, 'utf8')).trim()).toBe(authorization)
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect((await post({}, {})).status).toBe(401)
    expect((await post({}, { authorization, origin: 'https://example.org' })).status).toBe(403)
    expect((await post('x'.repeat(1024 * 1024))).status).toBe(413)
  })

  it('exposes read tools and one suggestion tool, and rejects mutation calls', async () => {
    const rpc = { jsonrpc: '2.0', id: 1 }
    const tools = await (await post({ ...rpc, method: 'tools/list' })).json()
    expect(tools.result.tools.map((tool: { name: string }) => tool.name))
      .toEqual(['status', 'search', 'reference', 'referenceSearch', 'referenceLinks', 'graph', 'projects', 'project', 'suggestAbstracts'])
    for (const name of ['repair', 'ingest', 'createNote', 'saveQuote', 'reindex', 'saveWatches', 'runWatches', 'usePointer']) {
      const response = await post({ ...rpc, method: 'tools/call', params: { name } })
      expect((await response.json()).result.isError).toBe(true)
    }
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
    expect((await (await post(null)).json()).error.code).toBe(-32600)
  })

  const call = async (name: string, args: unknown = {}) =>
    (await (await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json()).result

  it('puts a suggested abstract in the review queue and nowhere else', async () => {
    const root = path.join(dir, 'library')
    const item = { title: 'Soil and thyroid', abstract: 'Iodine varies.', doi: '10.1234/Soil' }
    const first = await call('suggestAbstracts', { items: [item] })
    expect(JSON.parse(first.content[0].text).results[0].status).toBe('waiting for review')
    expect((await readDiscoveries(root)).items).toMatchObject([{ kind: 'agent', url: 'https://doi.org/10.1234/soil' }])
    await expect(stat(path.join(root, 'content'))).rejects.toThrow()
    const invalid = await call('suggestAbstracts', { items: [{ title: 'No address', abstract: 'x' }] })
    expect(invalid.isError).toBe(true)
    expect(invalid.content[0].text).toContain('Give a doi')
  })

  it('answers a reference graph search on an empty library and explains an unknown work', async () => {
    expect(JSON.parse((await call('referenceSearch', { q: 'thyroid', missing: true, limit: 5 })).content[0].text))
      .toEqual({ works: [], total: 0, more: false, skipped: 0 })
    expect((await call('referenceLinks', { id: 'nothing' })).isError).toBe(true)
  })

  it('offers the pointer only with a window, checks its input and withholds clinical screens', async () => {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    const pointer = vi.fn(async (name: string) => name === 'lookAtScreen'
      ? { ok: true, result: { controls: [{ name: 'Clinic letter' }] } } : { ok: true, result: { done: true } })
    server = await startMcp(path.join(dir, 'library'), 0, pointer)
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/mcp'
    expect((await call('usePointer', { do: 'press', name: 'Save' })).isError).toBe(true)
    expect((await call('usePointer', { do: 'ask' })).isError).toBe(true)
    expect(pointer).not.toHaveBeenCalled()
    expect((await call('usePointer', { do: 'ask', name: 'Search' })).isError).toBeUndefined()
    const look = await call('lookAtScreen')
    expect(look.isError).toBe(true)
    expect(JSON.stringify(look)).not.toContain('Clinic letter')
  })
})
