import { notebook } from '@/lib/notebook'
import { Connections } from '@/components/connections'
import { loadManifest } from '@/src/core/store'
import { hypothesisRoot } from '@/src/core/paths'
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
  searchParams: Promise<{ quote?: string; project?: string; q?: string; note?: string; quoteIndex?: string }>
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
    const found = project.isOk()
      ? project.value.quotes.find((item) => item.id === query.quote && item.referenceId === referenceId)
      : undefined
    if (found) quote = { page: found.page, exact: found.exact }
  }

  const { notes } = await notebook()
  const projects = await client.projects({})
  const parsed = parseFrontmatter(reference.value.markdown)
  const method =
    parsed?.data.conversion && typeof parsed.data.conversion === 'object'
      ? String((parsed.data.conversion as { method?: string }).method ?? '')
      : ''

  return (
    <main className="wrap study">
      <StudyView
        id={reference.value.id}
        title={reference.value.title}
        body={parsed?.body ?? reference.value.markdown}
        quote={quote}
        notes={notes}
        sourceSha256={reference.value.sha256}
        noteId={query.note}
        quoteIndex={Number(query.quoteIndex)}
        projects={projects.isOk() ? projects.value.projects : []}
        method={method}
        key={[referenceId, query.quote, query.note, query.quoteIndex].join('-')}
        updatedAt={(await loadManifest(hypothesisRoot())).documents[referenceId]?.updatedAt}
        query={typeof query.q === 'string' ? query.q : undefined}
        project={quote ? query.project : undefined}
      />
      <Connections href={'/references/' + referenceId} />
    </main>
  )
}
