import { hypothesisRoot } from '../../../src/core/paths'
import { changeReview } from '../../../src/core/reference-reviews'

export async function POST(request: Request) {
  if (
    request.headers.get('sec-fetch-site') === 'cross-site' ||
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  ) {
    return Response.json({ message: 'Review updates require a local JSON request.' }, { status: 403 })
  }
  try {
    const review = await changeReview(hypothesisRoot(), await request.json())
    return Response.json({ review })
  } catch {
    return Response.json({ message: 'Could not save this review. Reload and check the current copy.' }, { status: 409 })
  }
}
