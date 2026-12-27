import { hypothesisApi } from '@/src/client'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

let handler: ReturnType<typeof hypothesisApi> | undefined

function api() {
  handler ??= hypothesisApi()
  return handler
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const base = process.env.HYPOTHESIS_BASE_PATH ?? '/hypothesis'
  let pathname = url.pathname
  if (pathname === base || pathname.startsWith(`${base}/`)) pathname = pathname.slice(base.length) || '/'
  if (pathname === '/api') pathname = '/'
  else if (pathname.startsWith('/api/')) pathname = pathname.slice(4)
  url.pathname = pathname.startsWith('/') ? pathname : `/${pathname}`
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: request.headers,
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer()
  }
  return api()(new Request(url, init), undefined)
}

export const GET = handle
export const POST = handle
