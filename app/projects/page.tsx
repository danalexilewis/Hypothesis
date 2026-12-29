import { PageBar, BackLink } from '@/components/page-bar'
import Link from 'next/link'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  const result = await hypothesisClient().projects({})
  return (
    <>
      <PageBar actions={<Link href="/notes">Open notebook</Link>}>
        <BackLink href="/handbook/projects">Recovery guide</BackLink>
      </PageBar>
      <main className="wrap narrow">
        <h1>Legacy projects</h1>
        <p>
          Projects are retired. Existing drafts and citations remain available here and on disk. New writing and quotes
          can be saved in the Notebook.
        </p>
        {result.isErr() ? (
          <p role="alert">Could not load projects. Reload to try again.</p>
        ) : !result.value.projects.length ? (
          <p className="meta">No legacy projects in this library.</p>
        ) : (
          <ul className="archive-list">
            {result.value.projects.map((project) => (
              <li key={project.slug}>
                <Link href={'/projects/' + project.slug}>{project.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  )
}
