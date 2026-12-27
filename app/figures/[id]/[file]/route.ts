import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import path from 'node:path'
import { lewisRoot, referencesDir } from '@/src/core/paths'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const FILE_NAME = /^p\d+-\d+\.png$/

export async function GET(_request: Request, context: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await context.params
  const referenceId = decodeURIComponent(id)
  const figure = decodeURIComponent(file)
  if (!FILE_NAME.test(figure) || referenceId.includes('..') || referenceId.includes('/') || referenceId.startsWith('.')) {
    return new Response('Not found', { status: 404 })
  }
  const target = path.join(referencesDir(lewisRoot()), referenceId, 'figures', figure)
  const info = await stat(target).catch(() => null)
  if (!info?.isFile()) return new Response('Not found', { status: 404 })
  const stream = Readable.toWeb(createReadStream(target)) as ReadableStream
  return new Response(stream, {
    headers: {
      'content-type': 'image/png',
      'content-length': String(info.size),
    },
  })
}
