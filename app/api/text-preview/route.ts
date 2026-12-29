import { hypothesisRoot } from '@/src/core/paths'
import { TextPreviews } from '@/src/core/text-preview'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const previews = new TextPreviews(hypothesisRoot())
const headers = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    const host = request.headers.get('host')
    if (!origin || !host || new URL(origin).host !== host || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new Error('invalid')
    if (Number(request.headers.get('content-length') ?? 0) > 8192 || !request.body) throw new Error('invalid')
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.length
        if (size > 8192) { await reader.cancel(); throw new Error('invalid') }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (input.action === 'preview' && typeof input.path === 'string' && input.path.length <= 4096) return Response.json(await previews.preview(input.path), { headers })
    if (input.action === 'cancel' && typeof input.token === 'string' && /^[a-f0-9]{64}$/.test(input.token)) { previews.cancel(input.token); return Response.json({ status: 'cancelled' }, { headers }) }
    if (input.action === 'approve' && typeof input.token === 'string' && /^[a-f0-9]{64}$/.test(input.token) && typeof input.title === 'string') return Response.json(await previews.approve(input.token, input.title), { headers })
  } catch { /* Return the same generic response for invalid inputs. */ }
  return Response.json({ status: 'error', message: 'Unable to read or import this file.' }, { status: 400, headers })
}
