import Link from 'next/link'
import { hypothesisClient } from '@/src/client'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import { Papers, Results } from '@/components/library'
import { Icon } from '@/components/icon'
import { matchPassage } from '@/components/passages'
import { parseFrontmatter } from '@/src/core/frontmatter'

export const dynamic = 'force-dynamic'

export default async function Library({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const input = (await searchParams).q
  const q = typeof input === 'string' ? input.trim() : ''
  const client = hypothesisClient()
  const { documents } = await loadManifest(hypothesisRoot())
  const papers = Object.values(documents).map(({ id, title, updatedAt, method }) => ({ id, title, updatedAt, method }))
  const result = q ? await client.search({ query: { q, limit: '20' } }) : null
  const projects = result?.isOk() ? await client.projects({}) : null
  const hits = await Promise.all(
    (result?.isOk() ? result.value.hits : []).map(async (hit) => {
      if (hit.collection === 'projects' && projects?.isOk()) {
        const project = projects.value.projects.find((p) => hit.href === '/projects/' + p.slug)
        return { ...hit, title: project?.title ?? hit.title }
      }
      if (hit.collection !== 'references') return hit
      const id = hit.href.slice('/references/'.length)
      const title = documents[id]?.title || hit.title
      const reference = await client.reference({ query: { id } })
      if (reference.isErr()) return { ...hit, title }
      const raw = reference.value.markdown
      const match = matchPassage(parseFrontmatter(raw)?.body ?? raw, q, hit.page)
      return { ...hit, title, ...match }
    }),
  )
  return (
    <main className="wrap">
      <h1>{q ? 'Search results' : 'Library'}</h1>
      <form className="find" role="search" key={q}>
        <Icon name="search" size={23} />
        <input
          name="q"
          type="search"
          defaultValue={q}
          required
          placeholder="Search the library"
          aria-label="Search library"
        />
        {q ? (
          <Link href="/" aria-label="Clear search">
            <Icon name="close" />
          </Link>
        ) : (
          <kbd>Ctrl / ⌘ K</kbd>
        )}
        <button aria-label="Search">
          <span>Search</span>
          <Icon name="right" />
        </button>
      </form>
      {result?.isErr() ? (
        <p role="alert" className="banner">
          {result.error.message}
        </p>
      ) : q ? (
        <Results projects={projects?.isOk() ? projects.value.projects : []} key={q} hits={hits} query={q} />
      ) : papers.length ? (
        <Papers papers={papers} />
      ) : (
        <section className="empty">
          <h2>Add your first papers</h2>
          <p>Import published PDFs to search their text and save quotes to a project.</p>
          <Link href="/import" className="primary">
            Import PDFs <Icon name="right" />
          </Link>
        </section>
      )}
    </main>
  )
}
