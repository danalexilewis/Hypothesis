import { hypothesisRoot } from '@/src/core/paths'
import { changeMatch } from '@/src/core/reference-trails'

export async function POST(request: Request) {
  if (
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    !request.headers.get('content-type')?.startsWith('application/json')
  )
    return new Response(null, { status: 403 })
  try {
    await changeMatch(hypothesisRoot(), await request.json())
    return Response.json({ ok: true })
  } catch {
    return Response.json({ message: 'Could not update this match. Reload and check both papers.' }, { status: 409 })
  }
}
