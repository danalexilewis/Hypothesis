import Link from 'next/link'
import { handbookPage } from '@/lib/source'
import { FirstPaper } from '@/components/first-paper'
import { hypothesisClient } from '@/src/client'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import { Papers, Results } from '@/components/library'
import { Icon } from '@/components/icon'
import { matchPassage } from '@/components/passages'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { readDiscoveries } from '@/src/core/discoveries'
import { DiscoveryReview } from '@/components/discovery-review'

export const dynamic = 'force-dynamic'

export default async function Library({ searchParams }: { searchParams: Promise<{ q?: string; view?: string }> }) {
  const { q: input, view } = await searchParams
  const q = typeof input === 'string' ? input.trim() : ''
  const client = hypothesisClient()
  const { documents } = await loadManifest(hypothesisRoot())
  const papers = Object.values(documents).map(({ id, title, updatedAt, method }) => ({ id, title, updatedAt, method }))
  const discoveries = q ? null : await readDiscoveries(hypothesisRoot()).catch(() => null)
  const result = q ? await client.search({ query: { q, limit: '20' } }) : null
  const hits = await Promise.all(
    (result?.isOk() ? result.value.hits : []).map(async (hit) => {
      if (hit.collection === 'handbook') {
        const slug = hit.href.split('/').at(2)
        const guide = await handbookPage(slug ? [slug] : []).catch(() => null)
        if (guide) return { ...hit, title: guide.title, snippet: guide.description }
      }
      if (hit.collection !== 'references') return hit
      const id = hit.href.slice('/references/'.length)
      const title = documents[id]?.title || hit.title
      const reference = await client.reference({ query: { id } })
      if (reference.isErr()) return { ...hit, title }
      const raw = reference.value.markdown
      const match = matchPassage(parseFrontmatter(raw)?.body ?? raw, q, hit.page, documents[id]?.method)
      return { ...hit, title, ...match }
    }),
  )
  const search = (
    <>
      <h1>{q ? 'Search results' : 'Library'}</h1>
      <form className="find" role="search" key={q}>
        <Icon name="search" size={23} />
        <input
          name="q"
          type="search"
          defaultValue={q}
          required
          placeholder="Search papers and notes"
          aria-label="Search library"
        />
        {q ? (
          <Link href="/" aria-label="Clear search">
            <Icon name="close" />
          </Link>
        ) : null}
        <button aria-label="Search" className={!q && !papers.length ? 'secondary' : undefined}>
          <span>Search</span>
          <Icon name="right" />
        </button>
      </form>
    </>
  )
  if (q)
    return (
      <Results key={q} hits={hits} query={q} failed={result?.isErr()}>
        {search}
        {result?.isErr() && (
          <p role="alert" className="banner">
            {result.error.message}
          </p>
        )}
        {result?.isOk() && !result.value.index.ok && (
          <p role="status" className="banner">
            Search results may be incomplete while the index needs attention. {result.value.index.detail}
          </p>
        )}
      </Results>
    )
  return (
    <DiscoveryReview
      initial={discoveries?.items ?? []}
      latest={discoveries?.latest ?? null}
      unavailable={!discoveries}
      findings={view === 'findings'}
    >
      {search}
      {papers.length ? <Papers papers={papers} /> : <FirstPaper />}
    </DiscoveryReview>
  )
}
