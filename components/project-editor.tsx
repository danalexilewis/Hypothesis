'use client'

import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function ProjectEditor({ slug, body }: { slug: string; body: string }) {
  const [text, setText] = useState(body)
  const [message, setMessage] = useState('')

  async function save() {
    const response = await fetch(`${base}/api/project-document`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ slug, body: text }),
    })
    const payload = (await response.json()) as { message?: string }
    setMessage(response.ok ? 'Saved.' : (payload.message ?? 'Could not save.'))
  }

  return (
    <div>
      <textarea className="field" value={text} onChange={(event) => setText(event.target.value)} aria-label="Project document" />
      <div className="row">
        <button type="button" onClick={() => void save()}>
          Save document
        </button>
        {message ? <span className="hypothesis-meta">{message}</span> : null}
      </div>
    </div>
  )
}
