import { createServer, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { hypothesisReadDispatcher } from './client'
import { mcpTokenPath } from './core/paths'

const tools = [
  {
    name: 'status',
    description: 'Library counts, whether qmd is ready, and when the index was last built.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'search',
    description: 'Search the hypothesis qmd index. Read-only.',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string' },
        limit: { type: 'string' },
      },
      required: ['q'],
      additionalProperties: false,
    },
  },
  {
    name: 'graph',
    description: 'Reference, project, and citation links.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'projects',
    description: 'List project folders.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'project',
    description: 'Read one project document, its quotes, and the generated appendix.',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string' } },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'reference',
    description: 'Read one assembled study, including page markdown.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
] as const

export async function ensureMcpToken(root: string): Promise<string> {
  const file = mcpTokenPath(root)
  try {
    const existing = (await readFile(file, 'utf8')).trim()
    if (existing) return existing
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const token = randomBytes(32).toString('hex')
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, `${token}\n`, { mode: 0o600 })
  return token
}

export async function startMcp(root: string, port: number): Promise<Server> {
  const token = await ensureMcpToken(root)
  const dispatcher = hypothesisReadDispatcher(root)
  const server = createServer((request, response) => {
    // Local agents use bearer authentication. Never accept requests from web pages.
    if (request.headers.origin || !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(request.headers.host ?? '')) {
      response.writeHead(403).end()
      return
    }
    if (request.url !== '/mcp' && request.url !== '/') {
      response.writeHead(404).end()
      return
    }
    if (request.method === 'GET') {
      response.writeHead(405, { 'content-type': 'application/json', allow: 'POST' })
      response.end(JSON.stringify({ message: 'POST a JSON-RPC body. GET is not a stream.' }))
      return
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST' })
      response.end()
      return
    }
    if (!bearerOk(request.headers.authorization, token)) {
      response.writeHead(401, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ message: 'Bearer token required.' }))
      return
    }
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 1024 * 1024) {
        if (!response.writableEnded) response.writeHead(413).end()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (response.writableEnded) return
      void answer(Buffer.concat(chunks).toString('utf8'), dispatcher).then((body) => {
        if (body == null) {
          response.writeHead(202)
          response.end()
          return
        }
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify(body))
      }).catch(() => {
        response.writeHead(500).end()
      })
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  return server
}

function bearerOk(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header ?? '')
  const expected = Buffer.from(`Bearer ${token}`)
  if (given.length !== expected.length) return false
  return timingSafeEqual(given, expected)
}

async function answer(
  raw: string,
  dispatcher: ReturnType<typeof hypothesisReadDispatcher>,
): Promise<Record<string, unknown> | null> {
  let message: { jsonrpc?: string; id?: unknown; method?: string; params?: unknown }
  try {
    message = JSON.parse(raw) as typeof message
  } catch {
    return { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } }
  }
  const id = message.id
  if (id === undefined) return null
  if (message.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'hypothesis', version: '1.0.0' },
      },
    }
  }
  if (message.method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools } }
  }
  if (message.method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (message.method !== 'tools/call') {
    return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }
  }
  const params = (message.params ?? {}) as { name?: string; arguments?: Record<string, unknown> }
  const name = params.name ?? ''
  if (!tools.some((tool) => tool.name === name)) {
    return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `No tool ${name}.` }], isError: true } }
  }
  const result = await dispatcher.dispatch(name, toolArgs(name, params.arguments ?? {}))
  if (result.isErr()) {
    return {
      jsonrpc: '2.0',
      id,
      result: { content: [{ type: 'text', text: result.error.message }], isError: true },
    }
  }
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: JSON.stringify(result.value, null, 2) }] },
  }
}

function toolArgs(name: string, args: Record<string, unknown>): unknown {
  if (name === 'search') return { query: { q: String(args.q ?? ''), limit: args.limit == null ? undefined : String(args.limit) } }
  if (name === 'project') return { query: { slug: String(args.slug ?? '') } }
  if (name === 'reference') return { query: { id: String(args.id ?? '') } }
  return {}
}
