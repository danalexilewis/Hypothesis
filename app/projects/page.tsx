import Link from 'next/link'
import { CreateProject } from '@/components/create-project'
import { lewisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  const projects = await lewisClient().projects({})
  const list = projects.isOk() ? projects.value.projects : []

  return (
    <main className="lewis-main">
      <h1>Projects</h1>
      <p className="lewis-meta">A project holds the hits he saved, the quotes, and one document.</p>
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
