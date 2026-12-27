'use client'

import Link from 'next/link'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function SaveHit({
  hit,
  projects,
}: {
  projects: { slug: string; title: string }[]
  hit: { title: string; href: string; snippet: string; page: number | null }
}) {
  const [project, setProject] = useState(projects[0]?.slug ?? '')
  const [message, setMessage] = useState('')
  if (!projects.length)
    return (
      <Link className="action" href="/projects">
        Create a project
      </Link>
    )

  const referenceId = hit.href.replace(/^\/references\//, '')

  async function save() {
    try {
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
      setMessage(response.ok ? 'Paper saved.' : (body.message ?? 'Could not save.'))
    } catch {
      setMessage('Could not save. Check your connection.')
    }
  }

  return (
    <div className="row">
      <select
        className="select"
        value={project}
        onChange={(event) => {
          setProject(event.target.value)
          setMessage('')
        }}
        aria-label="Project"
      >
        {projects.map((item) => (
          <option key={item.slug} value={item.slug}>
            {item.title}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => void save()}>
        Save to project
      </button>
      {message ? <span className="meta">{message}</span> : null}
    </div>
  )
}
