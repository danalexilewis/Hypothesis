import { notFound } from 'next/navigation'
import { StudyView } from '@/components/study-view'
import { hypothesisClient } from '@/src/client'
import { parseFrontmatter } from '@/src/core/frontmatter'

export const dynamic = 'force-dynamic'

export default async function ReferencePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string[] }>
  searchParams: Promise<{ quote?: string; project?: string }>
}) {
  const { id } = await params
  const query = await searchParams
  const referenceId = id.map(decodeURIComponent).join('/')
  const client = hypothesisClient()
  const reference = await client.reference({ query: { id: referenceId } })
  if (reference.isErr()) notFound()

  let quote: { page: number; exact: string } | null = null
  if (query.quote && query.project) {
    const project = await client.project({ query: { slug: query.project } })
    const found = project.isOk() ? project.value.quotes.find((item) => item.id === query.quote) : undefined
    if (found) quote = { page: found.page, exact: found.exact }
  }

  const projects = await client.projects({})
  const parsed = parseFrontmatter(reference.value.markdown)
  const method =
    parsed?.data.conversion && typeof parsed.data.conversion === 'object'
      ? String((parsed.data.conversion as { method?: string }).method ?? '')
      : ''

  return (
    <main className="hypothesis-main">
      <StudyView
        id={reference.value.id}
        title={reference.value.title}
        body={parsed?.body ?? reference.value.markdown}
        quote={quote}
        projects={projects.isOk() ? projects.value.projects : []}
        method={method}
      />
    </main>
  )
}
