'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function CreateNote() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [message, setMessage] = useState('')

  async function create() {
    const response = await fetch(`${base}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, body }),
    })
    const payload = (await response.json()) as { id?: string; message?: string }
    if (!response.ok || !payload.id) {
      setMessage(payload.message ?? 'The note was not saved.')
      return
    }
    router.push(`/notes/${payload.id}`)
    router.refresh()
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
    >
      <p>
        <input
          required
          className="field"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Note title"
          aria-label="Note title"
        />
      </p>
      <p>
        <label>
          Note (required)
          <textarea
            required
            className="field"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            aria-label="Note"
          />
        </label>
      </p>
      <div className="row">
        <button type="submit">Save note</button>
        {message ? <span className="meta">{message}</span> : null}
      </div>
    </form>
  )
}
