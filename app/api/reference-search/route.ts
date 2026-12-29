import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get('query')?.trim().toLowerCase() ?? ''
  const { documents } = await loadManifest(hypothesisRoot())
  return Response.json(Object.values(documents).filter((paper) => term && paper.title.toLowerCase().includes(term)).map((paper) => ({ title: paper.title, content: paper.title, href: '/references/' + paper.id, snippet: '', collection: 'Sources', page: null })))
}
