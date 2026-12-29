import { describe, expect, it } from 'vitest'
import { startProxy } from './prefix-proxy'
import { createServer } from 'node:http'
import { once } from 'node:events'

describe('local proxy', () => {
  it('does not forward MCP traffic when the agent service could not start', async () => {
    const server = await startProxy({ listen: 0, nextPort: 1, prefix: '/hypothesis' })
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('No proxy port')
      const response = await fetch(`http://127.0.0.1:${address.port}/mcp`, { method: 'POST' })
      expect(response.status).toBe(503)
    } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
  })

  it('preserves the browser-facing host for same-origin local actions', async () => {
    const upstream = createServer((request, response) => response.end(JSON.stringify({ host: request.headers.host, origin: request.headers.origin, url: request.url })))
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const address = upstream.address()
    if (!address || typeof address === 'string') throw Error('No upstream port')
    const proxy = await startProxy({ listen: 0, nextPort: address.port, prefix: '/hypothesis' })
    try {
      const listening = proxy.address()
      if (!listening || typeof listening === 'string') throw Error('No proxy port')
      const origin = `http://127.0.0.1:${listening.port}`
      const response = await fetch(`${origin}/api/peers`, { method: 'POST', headers: { origin }, body: 'test' })
      expect(await response.json()).toEqual({ host: `127.0.0.1:${listening.port}`, origin, url: '/hypothesis/api/peers' })
    } finally {
      await Promise.all([new Promise<void>(resolve => proxy.close(() => resolve())), new Promise<void>(resolve => upstream.close(() => resolve()))])
    }
  })
})
