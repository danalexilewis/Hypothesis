import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CitedDocument } from '@/components/cited-document'
import { ProjectEditor } from '@/components/project-editor'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const project = await hypothesisClient().project({ query: { slug } })
  if (project.isErr()) notFound()
  const value = project.value

  return (
    <main className="hypothesis-main">
      <h1>{value.title}</h1>
      <p className="hypothesis-meta">
        Citations use <code>{'<Cite id="q_..." />'}</code>. The appendix is generated from the quotes and saved hits.
      </p>
      <CitedDocument slug={value.slug} body={value.body} quotes={value.quotes} />
      <h2>Document</h2>
      <ProjectEditor slug={value.slug} body={value.body} />
      <h2>Appendix</h2>
      {value.appendix.length === 0 ? <p>Nothing saved into this project yet.</p> : null}
      {value.appendix.map((entry) => (
        <section className="hit" key={entry.referenceId}>
          <h3>
            <Link href={`/references/${entry.referenceId}`}>{entry.title}</Link>
          </h3>
          <p className="hypothesis-meta">
            {entry.consulted ? 'Consulted' : 'Quoted'}
            {entry.sha256 ? ` · sha256 ${entry.sha256.slice(0, 12)}` : ''}
          </p>
          <ul>
            {entry.quoted.map((quote) => (
              <li key={quote.id}>
                <Link href={`/references/${entry.referenceId}?quote=${quote.id}&project=${value.slug}#page-${quote.page}`}>
                  {quote.id} · page {quote.page}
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
