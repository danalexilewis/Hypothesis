import { TorrentDownloads } from '../../../src/core/torrent-download'
import { saveSharedMarkdown } from '../../../src/core/shared-markdown'
import { hypothesisRoot } from '../../../src/core/paths'
import { changeDiscovery, readDiscoveries } from '../../../src/core/discoveries'
import { canonicalMagnet, decodeForGate } from '../../../src/core/watch'
import { clinicalFindings } from '../../../src/core/gate'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Context = { magnet: string; discoveryKey?: string; findingTitle?: string; expires: number; approving?: boolean }
const state = globalThis as typeof globalThis & { hypothesisTorrentDownloads?: TorrentDownloads; hypothesisTorrentContexts?: Map<string, Context> }
const downloads = state.hypothesisTorrentDownloads ??= new TorrentDownloads()
const contexts = state.hypothesisTorrentContexts ??= new Map<string, Context>()
const headers = { 'Cache-Control': 'no-store' }

async function currentFinding(context: Context): Promise<boolean> {
  if (!context.discoveryKey) return true
  const { items } = await readDiscoveries(hypothesisRoot())
  return items.some(item => item.key === context.discoveryKey && item.url === context.magnet && item.title === context.findingTitle)
}

async function bodyWithinLimit(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') ?? 0) > 8192 || !request.body) throw new Error('Invalid request.')
  const reader = request.body.getReader()
  const parts: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > 8192) { await reader.cancel(); throw new Error('Invalid request.') }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  const body: unknown = JSON.parse(Buffer.concat(parts).toString('utf8'))
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Invalid request.')
  return body as Record<string, unknown>
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin')
    const host = request.headers.get('host')
    if (!origin || !host || new URL(origin).host !== host || request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return Response.json({ message: 'Request refused.' }, { status: 403, headers })
    }
    const input = await bodyWithinLimit(request)
    if (input.action === 'start' && typeof input.magnet === 'string' && input.magnet.length <= 4096) {
      const magnet = canonicalMagnet(input.magnet)
      if (!magnet || clinicalFindings(decodeForGate(input.magnet)).length) throw new Error('Invalid request.')
      const discoveryKey = input.discoveryKey === undefined ? undefined : input.discoveryKey
      const findingTitle = input.findingTitle === undefined ? undefined : input.findingTitle
      if (discoveryKey !== undefined && (typeof discoveryKey !== 'string' || !/^[a-f0-9]{64}$/.test(discoveryKey) || typeof findingTitle !== 'string')) throw new Error('Invalid request.')
      const context: Context = { magnet, discoveryKey: discoveryKey as string | undefined, findingTitle: findingTitle as string | undefined, expires: Date.now() + 20 * 60_000 }
      if (!await currentFinding(context)) return Response.json({ status: 'error', message: 'The finding changed. Return to it and try again.' }, { headers })
      const { id } = downloads.start(magnet)
      contexts.set(id, context)
      const timer = setTimeout(() => { if (!contexts.get(id)?.approving) { contexts.delete(id); downloads.cancel(id) } }, 20 * 60_000)
      timer.unref?.()
      return Response.json({ status: 'started', id }, { headers })
    }
    if (typeof input.id !== 'string' || !/^[a-f0-9]{48}$/.test(input.id)) throw new Error('Invalid request.')
    const id = input.id
    const context = contexts.get(id)
    if (!context || context.expires <= Date.now()) { downloads.cancel(id); contexts.delete(id); return Response.json({ status: 'error', message: 'This download is no longer available.' }, { headers }) }
    if (input.action === 'status') {
      const result = downloads.status(id)
      if (!result) { contexts.delete(id); return Response.json({ status: 'error', message: 'This download is no longer available.' }, { headers }) }
      return Response.json(result, { headers })
    }
    if (input.action === 'preview') return Response.json(await downloads.preview(id), { headers })
    if (input.action === 'cancel') {
      if (context.approving) return Response.json({ status: 'error', message: 'The paper is already being added.' }, { headers })
      downloads.cancel(id); contexts.delete(id); return Response.json({ status: 'cancelled' }, { headers })
    }
    if (input.action === 'approve') {
      if (input.title !== undefined) return Response.json({ status: 'error', message: 'The shared text cannot be edited during approval.', retryable: true }, { headers })
      if (context.approving) return Response.json({ status: 'error', message: 'The item is already being added.' }, { headers })
      if (!await currentFinding(context) || contexts.get(id) !== context) return Response.json({ status: 'error', message: 'The finding changed. Return to it and try again.' }, { headers })
      context.approving = true
      const root = hypothesisRoot()
      const result = await downloads.approve(id, (bytes, canProceed) => saveSharedMarkdown(root, bytes, canProceed))
      contexts.delete(id)
      if (result.status !== 'approved') return Response.json({ status: 'error', message: result.message.startsWith('The library is busy.') ? result.message : 'The Markdown could not be added.' }, { headers })
      let reviewSaved = true
      if (context.discoveryKey) {
        try { await changeDiscovery(root, { key: context.discoveryKey, action: 'accept' }) } catch { reviewSaved = false }
      }
      return Response.json({ status: 'approved', result: { ...result.result, reviewSaved } }, { headers })
    }
    throw new Error('Invalid request.')
  } catch {
    return Response.json({ status: 'error', message: 'Could not process this download.' }, { status: 400, headers })
  }
}
