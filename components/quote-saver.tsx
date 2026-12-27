'use client'

import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function QuoteSaver({
  referenceId,
  pages,
  projects,
}: {
  referenceId: string
  pages: { number: number; text: string }[]
  projects: { slug: string; title: string }[]
}) {
  const [project, setProject] = useState(projects[0]?.slug ?? '')
  const [message, setMessage] = useState('')

  async function save() {
    const exact = window.getSelection()?.toString().trim() ?? ''
    const page = pages.find((item) => item.text.includes(exact))
    if (!exact || !page) {
      setMessage('Select a passage that appears on a single page.')
      return
    }
    if (!project) {
      setMessage('Create a project first.')
      return
    }
    const response = await fetch(`${base}/api/quotes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ project, referenceId, page: page.number, exact }),
    })
    const body = (await response.json()) as { message?: string; id?: string }
    setMessage(response.ok ? `Saved ${body.id} to ${project}.` : (body.message ?? 'The quote was not saved.'))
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
        Save selection to project
      </button>
      {message ? <span className="hypothesis-meta">{message}</span> : null}
    </div>
  )
}
