import { PrivatePeer } from '../../../src/core/peer'
import { hypothesisRoot } from '../../../src/core/paths'
import { peerSharingEnabled } from '../../../src/core/sharing-availability'
import { LibraryBusyError } from '../../../src/core/library-mutation'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const peer = new PrivatePeer(hypothesisRoot())
const noStore = { 'Cache-Control': 'no-store' }

export async function GET() {
  if (!peerSharingEnabled) peer.stop()
  return Response.json({ ...peer.status(), available: peerSharingEnabled }, { headers: noStore })
}

export async function POST(request: Request) {
  // A browser on another origin must not trigger a share or approve an incoming item.
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  try {
    if (!origin || !host || new URL(origin).host !== host || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return Response.json({ message: 'Request refused.' }, { status: 403, headers: noStore })
    if (!peerSharingEnabled) { peer.stop(); return Response.json({ message: 'Sharing is currently unavailable.' }, { status: 503, headers: noStore }) }
    if (Number(request.headers.get('content-length') ?? 0) > 512_000 || !request.body) throw new Error('Request too large.')
    const reader = request.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 512_000) { await reader.cancel(); throw new Error('Request too large.') }
        chunks.push(value)
      }
    } finally { reader.releaseLock() }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    switch (input.action) {
      case 'identity': return Response.json(await peer.createIdentity(), { headers: noStore })
      case 'start': return Response.json(await peer.start(input.host, input.port, input.allowedCertificates), { headers: noStore })
      case 'stop': peer.stop(); return Response.json(peer.status(), { headers: noStore })
      case 'send': await peer.send(input.host, input.port, input.recipientCertificate, input.kind, input.id); return Response.json({ status: 'sent' }, { headers: noStore })
      case 'preview': return Response.json(await peer.preview(input.id), { headers: noStore })
      case 'approve': {
        if (input.title !== undefined) throw new Error('Shared Markdown cannot be edited during approval.')
        const result = await peer.approve(input.id)
        const approved = !('decision' in result) || result.decision === 'added' || result.decision === 'unchanged'
        return Response.json({ status: approved ? 'approved' : 'error', result }, { headers: noStore })
      }
      case 'reject': return Response.json({ status: 'rejected', ...peer.reject(input.id) }, { headers: noStore })
      case 'undo-reject': peer.undoReject(input.id); return Response.json({ status: 'restored' }, { headers: noStore })
      default: throw new Error('Unknown action.')
    }
  } catch (error) {
    return Response.json({ message: error instanceof LibraryBusyError ? error.message : 'Private sharing could not complete this action.' }, { status: 400, headers: noStore })
  }
}
