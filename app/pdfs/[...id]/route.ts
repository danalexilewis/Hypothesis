import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { hypothesisRoot, sha256 } from '../../../src/core/paths'
import { loadManifest } from '../../../src/core/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, context: { params: Promise<{ id: string[] }> }) {
  const { id } = await context.params
  const referenceId = id.map(decodeURIComponent).join('/')
  if (referenceId.includes('..') || referenceId.startsWith('/')) {
    return new Response('Not found', { status: 404 })
  }
  const document = (await loadManifest(hypothesisRoot())).documents[referenceId]
  if (!document) return new Response('Not found', { status: 404 })
  // The original can be replaced after import. Never serve unverified replacement bytes.
  const bytes = await readFile(document.pdfPath).catch(() => null)
  if (!bytes) return new Response('The PDF is not on disk.', { status: 404 })
  if (sha256(bytes) !== document.sourceSha256) {
    return new Response('The PDF has changed. Reimport it before opening it.', { status: 409 })
  }
  const filename = path.basename(document.pdfPath).replace(/[^ -~]|["\\]/g, '_')
  return new Response(bytes, {
    headers: {
      'content-type': 'application/pdf',
      'content-length': String(bytes.length),
      'content-disposition': `inline; filename="${filename}"`,
    },
  })
}
