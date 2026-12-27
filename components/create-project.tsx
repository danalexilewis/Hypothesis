'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function CreateProject() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')

  async function create() {
    const response = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title }),
    })
    const payload = (await response.json()) as { slug?: string; message?: string }
    if (!response.ok || !payload.slug) {
      setMessage(payload.message ?? 'The project was not created.')
      return
    }
    router.push(`/projects/${payload.slug}`)
    router.refresh()
  }

  return (
    <form
      className="row"
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <input
        className="field"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="New project"
        aria-label="Project title"
      />
      <button type="submit">Create project</button>
      {message ? <span className="meta">{message}</span> : null}
    </form>
  )
}
