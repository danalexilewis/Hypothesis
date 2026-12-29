import http from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'

export function startProxy(options: { listen: number; nextPort: number; mcpPort?: number; prefix: string }): Promise<http.Server> {
  const prefix = options.prefix.endsWith('/') ? options.prefix.slice(0, -1) : options.prefix
  const server = http.createServer((request, response) => {
    const url = request.url ?? '/'
    const pathOnly = url.split('?')[0] ?? '/'
    if (pathOnly === '/mcp' || pathOnly.startsWith('/mcp/')) {
      if (options.mcpPort == null) {
        response.writeHead(503, { 'content-type': 'text/plain' }).end('The Hypothesis agent service is unavailable.')
        return
      }
      forward(request, response, options.mcpPort, url)
      return
    }
    // Tailnet callers can read the library. Only a direct local client may mutate it.
    const localHost = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(request.headers.host ?? '')
    const forwarded = request.headers['x-forwarded-for'] || request.headers['tailscale-user-login']
    if (request.method !== 'GET' && request.method !== 'HEAD' && (!localHost || forwarded)) {
      response.writeHead(403).end('This action is available only on the local machine.')
      return
    }
    forward(request, response, options.nextPort, withPrefix(prefix, url))
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.listen, '127.0.0.1', () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}

function withPrefix(prefix: string, url: string): string {
  const queryAt = url.indexOf('?')
  const path = queryAt >= 0 ? url.slice(0, queryAt) : url
  const query = queryAt >= 0 ? url.slice(queryAt) : ''
  let next = path
  if (next === prefix || next.startsWith(`${prefix}/`)) {
    // The caller already included the public prefix.
  } else if (next === '/' || next === '') {
    next = prefix
  } else {
    next = `${prefix}${next.startsWith('/') ? next : `/${next}`}`
  }
  if (next.length > 1 && next.endsWith('/')) next = next.slice(0, -1)
  return `${next}${query}`
}

function forward(request: IncomingMessage, response: ServerResponse, port: number, target: string) {
  // Preserve the browser-facing Host so same-origin checks in local routes can
  // compare it to Origin, even though the Next server listens on another port.
  const headers = { ...request.headers }
  const upstream = http.request(
    { hostname: '127.0.0.1', port, path: target, method: request.method, headers },
    (incoming) => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers)
      incoming.pipe(response)
    },
  )
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502, { 'content-type': 'text/plain' })
    response.end('The Hypothesis server is not answering.')
  })
  request.pipe(upstream)
}
