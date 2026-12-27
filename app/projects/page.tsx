import Link from 'next/link'
import { CreateProject } from '@/components/create-project'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  const projects = await hypothesisClient().projects({})
  const list = projects.isOk() ? projects.value.projects : []

  return (
    <main className="wrap narrow">
      <h1>Projects</h1>
      <p className="meta">Save papers and quotes together, then cite them in your draft.</p>
      <CreateProject />
      {list.length === 0 ? <p>No projects yet.</p> : null}
      <ul>
        {list.map((project) => (
          <li key={project.slug}>
            <Link href={`/projects/${project.slug}`}>{project.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
