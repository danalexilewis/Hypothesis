import { handbookPage, handbookSlugs } from '@/lib/source'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get('query')?.trim().toLowerCase() ?? ''
  const pages = await Promise.all(handbookSlugs.map((slug) => handbookPage(slug === 'index' ? [] : [slug])))
  return Response.json(pages.filter((page) => page && term && (page.title + ' ' + page.body).toLowerCase().includes(term)).map((page) => ({ title: page!.title, content: page!.title + '\n' + page!.body, href: page!.slug === 'index' ? '/handbook' : '/handbook/' + page!.slug, snippet: page!.description, collection: 'Help', page: null })))
}
