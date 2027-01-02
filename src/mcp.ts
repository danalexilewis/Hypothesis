import { createServer, type Server } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { hypothesisReadDispatcher } from './client'
import { mcpTokenPath } from './core/paths'

const object = (properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
})
const text = (description: string) => ({ type: 'string', description })
const paging = {
  offset: { type: 'integer', minimum: 0, description: 'Results to skip.' },
  limit: { type: 'integer', minimum: 1, description: 'Results to return.' },
}
const reads = { readOnlyHint: true, openWorldHint: false }

const tools = [
  {
    name: 'status',
    description: 'Library counts, whether qmd is ready, and when the index was last built.',
    inputSchema: object(),
  },
  {
    name: 'search',
    description:
      'Keyword search of the local qmd index: approved papers, the person’s notes and the handbook. Returns ranked snippets with a page where known. Up to 20 at a time within the first 100.',
    inputSchema: object(
      {
        q: text('Words to look for.'),
        collection: { type: 'string', enum: ['references', 'notes', 'handbook'], description: 'Rank one collection only. Papers are "references".' },
        ...paging,
      },
      ['q'],
    ),
  },
  {
    name: 'reference',
    description: 'Read one paper in the library, including its page text. Quote it exactly.',
    inputSchema: object({ id: text('The part of a search result’s href after /references/.') }, ['id']),
  },
  {
    name: 'referenceSearch',
    description:
      'Search the reference graph: papers in the library and the works their bibliographies cite, most cited first. Matches title, DOI, PMID and the words of the citing entries. Leave q out to list everything. When citing a paper in chat, include both available links: Open in Hypothesis (articleLink) and View original article (originalUrl). Append ?page=7 only to articleLink when the page is known.',
    inputSchema: object({
      q: text('Words, a DOI or a PMID.'),
      missing: { type: 'boolean', description: 'Only works that are cited but not in the library.' },
      ...paging,
    }),
  },
  {
    name: 'referenceLinks',
    description:
      'What one work cites and what cites it, with each bibliography entry and the exact sentences that mention it. Counts cover numbered bibliographies of papers in this library only. Cite both articleLink and originalUrl when available.',
    inputSchema: object({ id: text('A work id from referenceSearch, or a paper id from the library.'), ...paging }, ['id']),
  },
  {
    name: 'graph',
    description: 'All links between papers, notes and citations. Use referenceSearch to look for something.',
    inputSchema: object(),
  },
  { name: 'projects', description: 'List retired project folders.', inputSchema: object() },
  {
    name: 'project',
    description: 'Read one retired project, its quotes, and the generated appendix.',
    inputSchema: object({ slug: text('From projects.') }, ['slug']),
  },
].map((tool) => ({ ...tool, annotations: reads }))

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
  const result = await dispatcher.dispatch(name, { query: queryOf(params.arguments ?? {}) })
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

// The contract is shared with HTTP, where every query value is a string.
function queryOf(args: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]))
}
