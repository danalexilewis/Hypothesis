'use client'

import { useEffect, useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function SaveHit({
  hit,
}: {
  hit: { title: string; href: string; snippet: string; page: number | null }
}) {
  const [projects, setProjects] = useState<{ slug: string; title: string }[]>([])
  const [project, setProject] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    void fetch(`${base}/api/projects`)
      .then((response) => response.json())
      .then((body: { projects?: { slug: string; title: string }[] }) => {
        const list = body.projects ?? []
        setProjects(list)
        if (list[0]) setProject(list[0].slug)
      })
      .catch(() => setProjects([]))
  }, [])

  const referenceId = hit.href.replace(/^\/references\//, '')

  async function save() {
    if (!project) {
      setMessage('Create a project first.')
      return
    }
    const response = await fetch(`${base}/api/hits`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        project,
        referenceId,
        title: hit.title,
        snippet: hit.snippet,
        page: hit.page,
      }),
    })
    const body = (await response.json()) as { message?: string; referenceId?: string }
    setMessage(response.ok ? `Saved to ${project}.` : (body.message ?? 'Could not save.'))
  }

  return (
    <div className="row">
      <select className="select" value={project} onChange={(event) => setProject(event.target.value)} aria-label="Project">
        {projects.length === 0 ? <option value="">No projects yet</option> : null}
        {projects.map((item) => (
          <option key={item.slug} value={item.slug}>
            {item.title}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => void save()}>
        Save to project
      </button>
      {message ? <span className="hypothesis-meta">{message}</span> : null}
    </div>
  )
}
