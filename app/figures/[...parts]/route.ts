import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import path from 'node:path'
import { hypothesisRoot, referencesDir } from '@/src/core/paths'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const FILE_NAME = /^p\d+-\d+\.png$/

export async function GET(_request: Request, context: { params: Promise<{ parts: string[] }> }) {
  const { parts } = await context.params
  const figure = parts.at(-1) ?? ''
  const referenceId = parts.slice(0, -1).join('/')
  if (!FILE_NAME.test(figure) || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(referenceId)) {
    return new Response('Not found', { status: 404 })
  }
  const target = path.join(referencesDir(hypothesisRoot()), referenceId, 'figures', figure)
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
