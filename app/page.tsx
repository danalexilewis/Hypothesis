import Link from 'next/link'
import { hypothesisClient } from '@/src/client'
import { SaveHit } from '@/components/save-hit'

export const dynamic = 'force-dynamic'

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const client = hypothesisClient()
  const status = await client.status({})
  const counts = status.isOk() ? status.value : null
  const search = q ? await client.search({ query: { q } }) : null

  return (
    <main className="hypothesis-main">
      <p className="hypothesis-meta">Endocrinology research library. Ctrl-K or Cmd-K searches the same index the bots use.</p>
      <form>
        <input className="hypothesis-search" name="q" defaultValue={q ?? ''} placeholder="Search studies, notes, and projects" aria-label="Search" />
      </form>
      {counts ? (
        <p className="hypothesis-meta">
          {counts.references} studies · {counts.projects} projects · {counts.failures} held back
          {counts.lastIndexedAt ? ` · last indexed ${counts.lastIndexedAt}` : ' · not indexed yet'}
          {counts.indexDetail ? ` · ${counts.indexDetail}` : ''}
        </p>
      ) : null}
      {search?.isErr() ? <p className="banner">{search.error.message}</p> : null}
      {search?.isOk() ? (
        <section>
          <p className="hypothesis-meta">
            qmd · {search.value.hits.length} hits
            {search.value.index.rebuilt ? ' · index rebuilt on this load' : ''}
            {search.value.index.lastIndexedAt ? ` · ${search.value.index.lastIndexedAt}` : ''}
          </p>
          {search.value.hits.map((hit) => (
            <article className="hit" key={`${hit.file}-${hit.snippet.slice(0, 40)}`}>
              <h2>
                <Link href={hit.href}>{hit.title}</Link>
              </h2>
              <p>{hit.snippet}</p>
              <p className="hypothesis-meta">
                {hit.collection}
                {hit.page ? ` · page ${hit.page}` : ''} · score {hit.score.toFixed(2)}
              </p>
              {hit.collection === 'references' ? <SaveHit hit={hit} /> : null}
            </article>
          ))}
          {search.value.hits.length === 0 ? <p>Nothing in the index matched.</p> : null}
        </section>
      ) : (
        <p>Type a query. Results come from qmd. The handbook’s own fuzzy search is Ctrl-Shift-K or Cmd-Shift-K.</p>
      )}
      {counts && counts.references === 0 ? (
        <p>
          No studies yet. <Link href="/import">Import published PDFs</Link> to get started.
        </p>
      ) : null}
    </main>
  )
}
