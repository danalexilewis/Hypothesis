import { localJson, noStore as headers } from '@/lib/local-request'
import { hypothesisRoot } from '@/src/core/paths'
import { highlightChange, saveHighlight } from '@/src/core/highlights'
import { ReadingError } from '@/src/core/source-integrity'

export async function POST(request: Request) {
  if (!localJson(request)) return Response.json({ message: 'Request refused.' }, { status: 403, headers })
  try {
    const result = highlightChange.safeParse(await request.json())
    if (!result.success)
      return Response.json({ message: 'Check the passage and annotation and try again.' }, { status: 400, headers })
    return Response.json(await saveHighlight(hypothesisRoot(), result.data), { headers })
  } catch (error) {
    const message = error instanceof ReadingError ? error.message : 'Could not save the highlight. Please try again.'
    return Response.json({ message }, { status: 409, headers })
  }
}
