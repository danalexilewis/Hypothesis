import Link from 'next/link'
import { handbookPage } from '@/lib/source'
import { FirstPaper } from '@/components/first-paper'
import { hypothesisClient } from '@/src/client'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import { Papers, Results } from '@/components/library'
import { LibrarySearchForm } from '@/components/library-search-form'
import { ResearchSearch } from '@/components/research-search'
import { Icon } from '@/components/icon'
import { ReferenceTrails, type TrailParams } from '@/components/reference-trails'
import { matchPassage, searchParamsFor } from '@/components/passages'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { readDiscoveries } from '@/src/core/discoveries'
import { DiscoveryReview } from '@/components/discovery-review'

export const dynamic = 'force-dynamic'

export default async function Library({
  searchParams,
}: {
  searchParams: Promise<TrailParams & { q?: string; view?: string; scope?: string; offset?: string; added?: string; finding?: string; shared?: string }>
}) {
  const params = await searchParams
  const { q: input, view, scope, offset: start, added } = params
  const collection = scope === 'references' || scope === 'notes' || scope === 'handbook' ? scope : undefined
  const offset = typeof start === 'string' && /^(20|40|60|80)$/.test(start) ? Number(start) : 0
  const q = typeof input === 'string' ? input.trim() : ''
  const client = hypothesisClient()
  const { documents } = await loadManifest(hypothesisRoot())
  const papers = Object.values(documents).map(({ id, title, updatedAt, method }) => ({ id, title, updatedAt, method }))
  const discoveries = q ? null : await readDiscoveries(hypothesisRoot()).catch(() => null)
  const result = q ? await client.search({ query: { q, collection, offset: String(offset), limit: '20' } }) : null
  const titleMatches =
    result?.isErr() && (!collection || collection === 'references')
      ? papers.filter((paper) =>
          q
            .toLowerCase()
            .split(/\s+/)
            .every((term) => paper.title.toLowerCase().includes(term)),
        )
      : []
  const hits = result?.isErr()
    ? titleMatches.slice(offset, offset + 20).map((paper) => ({
        title: paper.title,
        href: '/references/' + paper.id,
        collection: 'references',
        snippet: '',
        page: null,
        passage: 'none',
      }))
    : await Promise.all(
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
          const unverified = { page: null, snippet: '', passage: 'none' }
          if (reference.isErr()) return { ...hit, title, ...unverified }
          const raw = reference.value.markdown
          const match = matchPassage(parseFrontmatter(raw)?.body ?? raw, q, hit.page, documents[id]?.method)
          return { ...hit, title, ...(match ?? unverified) }
        }),
      )
  const search = (
    <>
      <h1>{q ? 'Search results' : 'Library'}</h1>
      <LibrarySearchForm key={q}>
        {collection && <input type="hidden" name="scope" value={collection} />}
        <Icon name="search" size={23} />
        <input
          id="library-query"
          name="q"
          type="search"
          defaultValue={q}
          required
          placeholder={
            collection
              ? { references: 'Search papers', notes: 'Search notes', handbook: 'Search help' }[collection]
              : 'Search papers and notes or paste an article link'
          }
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
      </LibrarySearchForm>
      <div className="desk-only" key={'online ' + q}>
        <ResearchSearch query={q} />
      </div>
    </>
  )
  if (q)
    return (
      <Results
        key={JSON.stringify([q, collection, offset])}
        scope={collection}
        offset={offset}
        more={result?.isOk() ? result.value.more : titleMatches.length > offset + 20 && offset < 80}
        hits={hits}
        query={q}
        failed={result?.isErr()}
      >
        {search}
        {typeof added === 'string' && Object.hasOwn(documents, added) && (
          <p className="banner" role="status">
            {result?.isOk() && result.value.index.ok ? 'Indexed by QMD' : 'Saved to your library'} ·{' '}
            <Link href={'/references/' + added}>{documents[added].title}</Link>
          </p>
        )}
        {result?.isErr() && (
          <p role="alert" className="banner">
            QMD search is unavailable.{' '}
            {collection && collection !== 'references'
              ? 'Switch to Papers to search titles.'
              : 'Showing paper titles only.'}{' '}
            <a href="">Retry search</a>
          </p>
        )}
        {result?.isOk() && !result.value.index.ok && (
          <p role="status" className="banner">
            Search results may be incomplete while the index needs attention. <a href="">Retry indexing</a>
          </p>
        )}
        <ReferenceTrails
          params={params}
          search={'/' + searchParamsFor(q, { scope: collection, offset })}
          ids={hits
            .filter((hit) => hit.collection === 'references')
            .map((hit) => hit.href.slice('/references/'.length))}
        />
      </Results>
    )
  return (
    <DiscoveryReview
      initial={discoveries?.items ?? []}
      latest={discoveries?.latest ?? null}
      unavailable={!discoveries}
      findings={view === 'findings'}
      finding={typeof params.finding === 'string' && /^[a-f0-9]{64}$/.test(params.finding) ? params.finding : undefined}
      sharedHash={typeof params.shared === 'string' && /^[a-f0-9]{64}$/.test(params.shared) ? params.shared : undefined}
    >
      {search}
      {papers.length ? <Papers papers={papers} /> : <FirstPaper />}
    </DiscoveryReview>
  )
}
