import { localJson, noStore as headers } from '@/lib/local-request'
import { LibraryBusyError } from '@/src/core/library-mutation'
import { hypothesisRoot } from '@/src/core/paths'
import { openArticle } from '@/src/core/open-article'
import { LinkError, saveLink } from '@/src/core/saved-links'

export async function POST(request: Request) {
  if (!localJson(request)) return Response.json({ message: 'Request refused.' }, { status: 403, headers })
  try {
    const body = await request.json()
    if (typeof body?.url === 'string' && /^hypothesis:/i.test(body.url.trim()))
      return Response.json(await openArticle(hypothesisRoot(), body.url.trim()), { headers })
    return Response.json(await saveLink(hypothesisRoot(), body), { headers })
  } catch (error) {
    const message = error instanceof LinkError || error instanceof LibraryBusyError ? error.message : 'Could not save this link. Please try again.'
    return Response.json({ message }, { status: 400, headers })
  }
}
