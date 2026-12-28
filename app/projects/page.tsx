import { Collection } from '@/components/collection'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  const projects = await hypothesisClient().projects({})
  if (projects.isErr())
    return (
      <main className="wrap">
        <h1>Projects</h1>
        <p role="alert">Could not load projects. Reload to try again.</p>
      </main>
    )
  const list = projects.value.projects

  return <Collection entries={list.map(({ slug, title }) => ({ id: slug, title }))} />
}
