import { PageBar, BackLink } from '@/components/page-bar'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const project = await hypothesisClient().project({ query: { slug } })
  if (project.isErr()) notFound()
  const value = project.value

  return (
    <>
      <PageBar actions={<Link href="/notes">Open notebook</Link>}>
        <BackLink href="/projects">Legacy projects</BackLink>
      </PageBar>
      <main className="wrap narrow">
        <h1>{value.title}</h1>
        <p>Legacy project (read-only). The original Markdown and citation files remain on disk.</p>
        <pre className="legacy-draft">{value.body}</pre>
        <h2>References</h2>
        {value.appendix.length === 0 ? <p>Nothing saved into this project yet.</p> : null}
        {value.appendix.map((entry) => (
          <section className="hit" key={entry.referenceId}>
            <h3>
              <Link href={`/references/${entry.referenceId}`}>{entry.title}</Link>
            </h3>
            <p className="meta">
              {entry.consulted ? 'Consulted' : 'Quoted'}
              {entry.sha256 ? ` · sha256 ${entry.sha256.slice(0, 12)}` : ''}
            </p>
            <ul>
              {entry.quoted.map((quote) => (
                <li key={quote.id}>
                  <Link
                    href={`/references/${entry.referenceId}?quote=${quote.id}&project=${value.slug}#page-${quote.page}`}
                  >
                    [{value.quotes.findIndex((item) => item.id === quote.id) + 1}] · Page {quote.page}
                  </Link>
                  <div>{quote.exact}</div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </>
  )
}
