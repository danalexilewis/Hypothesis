import { hypothesisRoot } from '../../../src/core/paths'
// @ts-expect-error The shared desktop verifier is CommonJS.
import { readVerifiedSource } from '../../../src/core/open-source.cjs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, context: { params: Promise<{ id: string[] }> }) {
  try {
    const { id } = await context.params
    const result = await readVerifiedSource(hypothesisRoot(), id.join('/')) as { bytes: Buffer; extension: string; mime: string }
    return new Response(new Uint8Array(result.bytes), { headers: {
      'Content-Type': result.mime,
      'Content-Length': String(result.bytes.length),
      'Content-Disposition': `attachment; filename="original.${result.extension}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } })
  } catch { return new Response('Original unavailable or changed.', { status: 404, headers: { 'Cache-Control': 'no-store' } }) }
}
