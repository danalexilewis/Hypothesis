import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import path from 'node:path'
import { lewisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, context: { params: Promise<{ id: string[] }> }) {
  const { id } = await context.params
  const referenceId = id.map(decodeURIComponent).join('/')
  if (referenceId.includes('..') || referenceId.startsWith('/')) {
    return new Response('Not found', { status: 404 })
  }
  const document = (await loadManifest(lewisRoot())).documents[referenceId]
  if (!document) return new Response('Not found', { status: 404 })
  const info = await stat(document.pdfPath).catch(() => null)
  if (!info?.isFile()) return new Response('The PDF is not on disk.', { status: 404 })
  const stream = Readable.toWeb(createReadStream(document.pdfPath)) as ReadableStream
  const filename = path.basename(document.pdfPath).replace(/["\r\n]/g, '')
  return new Response(stream, {
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(info.size),
      'content-disposition': `inline; filename="${filename}"`,
    },
  })
}
