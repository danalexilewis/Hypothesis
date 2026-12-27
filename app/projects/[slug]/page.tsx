import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Icon } from '@/components/icon'
import { ProjectEditor } from '@/components/project-editor'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const project = await hypothesisClient().project({ query: { slug } })
  if (project.isErr()) notFound()
  const value = project.value

  return (
    <main className="wrap">
      <Link className="action" href="/projects">
        <Icon name="left" />
        Projects
      </Link>
      <h1>{value.title}</h1>
      <ProjectEditor
        key={value.slug}
        slug={value.slug}
        body={value.body}
        quotes={value.quotes}
        titles={Object.fromEntries(value.appendix.map((e) => [e.referenceId, e.title]))}
      />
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
  )
}
