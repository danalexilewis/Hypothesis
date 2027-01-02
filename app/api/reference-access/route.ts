import { hypothesisRoot } from '../../../src/core/paths'
import { changeAccess } from '../../../src/core/reference-access'

export async function POST(request: Request) {
  if (
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    return Response.json({ message: 'Retry list updates require a local JSON request.' }, { status: 403 })
  }
  try {
    return Response.json(await changeAccess(hypothesisRoot(), await request.json()))
  } catch {
    return Response.json({ message: 'Could not update the retry list. Reload and try again.' }, { status: 409 })
  }
}
