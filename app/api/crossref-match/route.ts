import { hypothesisRoot } from '@/src/core/paths'
import { changeCrossrefMatch } from '@/src/core/reference-trails'

export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  if (
    (site && site !== 'same-origin') ||
    request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
  )
    return Response.json({ message: 'Use the local reference page.' }, { status: 403 })
  try {
    return Response.json(await changeCrossrefMatch(hypothesisRoot(), await request.json()))
  } catch {
    return Response.json(
      { message: 'Could not update this match. Reload the reference and try again.' },
      { status: 409 },
    )
  }
}
