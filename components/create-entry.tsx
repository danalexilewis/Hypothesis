'use client'

import dynamic from 'next/dynamic'
import type { Target } from '@/src/core/links'
import type { Note } from '@/src/core/notes'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from './icon'

const VisualEditor = dynamic(() => import('./visual-editor'), {
  ssr: false,
  loading: () => (
    <p className="editor-loading" role="status">
      Opening editor…
    </p>
  ),
})

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function CreateEntry({
  kind,
  targets = [],
  onChange,
  onCited,
  note: current,
}: {
  kind: 'note' | 'project'
  targets?: Target[]
  onChange?: (body: string) => void
  onCited?: (sources: string[]) => void
  note?: Note
}) {
  const router = useRouter()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const note = kind === 'note'
  const label = note ? 'Note title' : 'Project title'
  const segment = note ? 'notes' : 'projects'

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    if (form.has('attaching')) {
      setMessage('Wait for the citation to finish saving, then save the note.')
      return
    }
    const title = String(form.get('title') ?? '').trim()
    if (note && !form.has('body')) {
      setMessage('The editor is still opening. Please wait and try again. If it does not open, reload this page.')
      return
    }
    const body = String(form.get('body') ?? '')
    const citations = form.has('citations') ? JSON.parse(String(form.get('citations'))) : undefined
    const edit = current ? { id: current.id, revision: current.revision } : undefined
    if (!title || (note && !current?.highlights.length && !body.trim())) {
      setMessage(note ? 'Enter a title and some text for your note.' : 'Enter a project title.')
      return
    }
    setMessage('')
    setBusy(true)
    const startingLocation = window.location.href
    try {
      const response = await fetch(base + '/api/' + segment, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(note ? { title, body, edit, citations } : { title }),
      })
      const payload = await response.json()
      const id = note ? payload.id : payload.slug
      if (!response.ok || !id) {
        setMessage(payload.message ?? 'Could not save. Try again.')
        setBusy(false)
        return
      }
      // A user can leave while a save is in flight. Do not pull them back to
      // the note after a newer navigation has completed.
      if (active.current && window.location.href === startingLocation) router.push('/' + segment + '/' + id)
    } catch {
      setMessage('Could not reach your library. Check your connection and try again.')
      setBusy(false)
    }
  }

  return (
    <form
      id={note ? 'note-form' : undefined}
      className={'entry-form' + (note ? ' note-editor' : '')}
      onSubmit={create}
      aria-busy={busy}
    >
      {!note && <h2>New project</h2>}
      <label>
        {label} <span>(required)</span>
        <input
          required
          name="title"
          defaultValue={current?.title}
          className="field"
          aria-label={label}
          placeholder={note ? 'e.g. Questions for journal club' : 'e.g. Literature review'}
        />
      </label>
      {note && <VisualEditor targets={targets} initial={current?.body} initialCitations={current?.citations} onChange={onChange!} onCited={onCited} />}
      {message && <p role="alert">{message}</p>}
      {note && busy && <p role="status">Saving note…</p>}
      {!note && (
        <button type="submit" disabled={busy}>
          <Icon name="plus" />
          {busy ? 'Saving…' : 'Create project'}
        </button>
      )}
    </form>
  )
}
