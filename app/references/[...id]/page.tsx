import { linkForPaper } from '@/src/core/open-article'
import { notebook } from '@/lib/notebook'
import { Connections } from '@/components/connections'
import { loadManifest } from '@/src/core/store'
import { hypothesisRoot } from '@/src/core/paths'
import { notFound } from 'next/navigation'
import { StudyView } from '@/components/study-view'
import { hypothesisClient } from '@/src/client'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { referenceBack } from '@/components/reference-jump'
import { checkOriginal, matchesSourceText } from '@/src/core/source-integrity'

export const dynamic = 'force-dynamic'

export default async function ReferencePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string[] }>
  searchParams: Promise<{
    jump?: string | string[]
    source?: string
    back?: string
    reviewFrom?: string
    from?: string
    quote?: string
    project?: string
    q?: string
    passage?: string
    scope?: string
    offset?: string
    note?: string
    quoteIndex?: string
  }>
}) {
  const { id } = await params
  const query = await searchParams
  const referenceId = id.map(decodeURIComponent).join('/')
  const client = hypothesisClient()
  const reference = await client.reference({ query: { id: referenceId } })
  if (reference.isErr()) notFound()

  let quote: { page: number; exact: string } | null = null
  const jumping = query.jump !== undefined || query.source !== undefined
  if (!jumping && query.quote && query.project) {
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
  const rawCitation = parsed?.data.citation
  let citation: { url: string; source?: string; publishedAt?: string; edition?:string } | undefined
  if (rawCitation && typeof rawCitation === 'object') {
    const candidate = rawCitation as Record<string, unknown>
    try {
      const url = new URL(String(candidate.url))
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
        citation = {
          url: url.toString(),
          edition: candidate.version === 'published' ? 'Published version' : candidate.version === 'accepted' ? 'Accepted manuscript' : candidate.version === 'submitted' ? 'Preprint' : candidate.version === 'unknown' ? 'Version unknown' : undefined,
          ...(typeof candidate.source === 'string' ? { source: candidate.source } : {}),
          ...(typeof candidate.publishedAt === 'string' ? { publishedAt: candidate.publishedAt } : {}),
        }
      }
    } catch {
      /* Older and manually edited studies need not have a citation link. */
    }
  }

  const document = (await loadManifest(hypothesisRoot())).documents[referenceId]
  let verified = false
  if (jumping && parsed && document && query.source === document.sourceSha256 && query.source === reference.value.sha256) {
    try {
      await checkOriginal(hypothesisRoot(), document)
      verified = true
    } catch {
      // The reader still opens, but must not point to unverified evidence.
    }
  }
  return (
    <StudyView
      articleHref={document ? await linkForPaper(hypothesisRoot(), document).catch(() => null) : null}
      jump={jumping ? { token: verified && typeof query.jump === 'string' ? query.jump : '', back: referenceBack(query.back) } : undefined}
      reviewBack={!jumping && query.reviewFrom ? referenceBack(query.reviewFrom) : undefined}
      from={query.from}
      id={reference.value.id}
      title={reference.value.title}
      body={parsed?.body ?? reference.value.markdown}
      quote={quote}
      notes={notes}
      sourceSha256={reference.value.sha256}
      sourceChanged={!!parsed && !matchesSourceText(parsed, method, reference.value.sha256)}
      noteId={jumping ? undefined : query.note}
      quoteIndex={Number(query.quoteIndex)}
      projects={projects.isOk() ? projects.value.projects : []}
      method={method}
      citation={citation}
      key={[referenceId, query.jump, query.source, verified, query.q, query.passage, query.quote, query.note, query.quoteIndex].join('-')}
      updatedAt={document?.updatedAt}
      scope={typeof query.scope === 'string' ? query.scope : undefined}
      offset={Number(query.offset)}
      passage={typeof query.passage === 'string' ? query.passage : undefined}
      query={!jumping && typeof query.q === 'string' ? query.q : undefined}
      project={quote ? query.project : undefined}
    >
      <Connections href={'/references/' + referenceId} sourceSha256={reference.value.sha256} />
    </StudyView>
  )
}
