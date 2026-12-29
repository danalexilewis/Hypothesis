import { hypothesisRoot } from '../../../src/core/paths'
import { PublicTorrentService } from '../../../src/core/torrent'
import { peerSharingEnabled } from '../../../src/core/sharing-availability'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const shared = globalThis as typeof globalThis & { hypothesisPublicTorrents?: PublicTorrentService }
const service = shared.hypothesisPublicTorrents ??= new PublicTorrentService(hypothesisRoot())
const headers = { 'Cache-Control': 'no-store' }
export async function GET() {
  if (!peerSharingEnabled) {
    await service.stopAll()
    return Response.json({ available: false, shares: [] }, { headers })
  }
  return Response.json({ available: true, shares: service.list() }, { headers })
}
export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    const host = request.headers.get('host')
    if (!origin || !host || new URL(origin).host !== host || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return Response.json({ message: 'Request refused.' }, { status: 403, headers })
    if (!peerSharingEnabled) { await service.stopAll(); return Response.json({ message: 'Sharing is currently unavailable.' }, { status: 503, headers }) }
    if (Number(request.headers.get('content-length') ?? 0) > 4096) throw new Error('Invalid request.')
    const reader = request.body?.getReader()
    if (!reader) throw new Error('Invalid request.')
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 4096) { await reader.cancel(); throw new Error('Invalid request.') }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body.action === 'start' && (body.kind === 'paper' || body.kind === 'note') && typeof body.id === 'string' && body.audience === 'public') return Response.json({ share: await service.start(body.kind, body.id, body.audience) }, { headers })
    if (body.action === 'stop' && typeof body.id === 'string' && /^[a-f0-9]{32}$/.test(body.id)) { await service.stop(body.id); return Response.json({ shares: service.list() }, { headers }) }
    throw new Error('Invalid request.')
  } catch (error) { return Response.json({ message: error instanceof Error ? error.message : 'Sharing could not be changed.' }, { status: 400, headers }) }
}
