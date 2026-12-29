import { localJson, noStore as headers } from '@/lib/local-request'
import { CopyError, createMarkdownCopy } from '@/src/core/markdown-copy'

export async function POST(request: Request) {
  if (!localJson(request)) return Response.json({ message: 'Request refused.' }, { status: 403, headers })
  try {
    return Response.json({ markdown: createMarkdownCopy(await request.json()) }, { headers })
  } catch (error) {
    const message = error instanceof CopyError ? error.message : 'Check the draft title, text and citations before saving a copy.'
    return Response.json({ message }, { status: 400, headers })
  }
}
