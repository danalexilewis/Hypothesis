'use client'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useState } from 'react'
import type { Selection } from '@/src/core/reading'
import { Icon } from './icon'
import { post } from './local-api'

export function QuoteSaver({
  referenceId, sourceSha256, unpaged, notes, selection, clear, busy, setBusy,
}: {
  referenceId: string
  sourceSha256: string
  unpaged: boolean
  notes: { id: string; title: string; revision: string }[]
  selection: Selection
  clear: () => void
  busy: boolean
  setBusy: (busy: boolean) => void
}) {
  const router = useRouter()
  const [noteId, setNoteId] = useState('')
  const [comment, setComment] = useState('')
  const [noteTitle, setNoteTitle] = useState('')
  const [savedNote, setSavedNote] = useState<{ id: string; title: string }>()
  const [error, setError] = useState('')
  async function saveNote() {
    if (!selection || busy) return
    setBusy(true)
    setError('')
    try {
      const target = notes.find((n) => n.id === noteId)
      if (noteId && !target) throw new Error('Choose a note again.')
      const result = await post<{ id: string; title: string }>('notes', {
        title: noteTitle,
        body: comment,
        highlight: { referenceId, sourceSha256, ...selection },
        addTo: target ? { id: target.id, revision: target.revision } : undefined,
      })
      setSavedNote(result)
      setComment('')
      setNoteTitle('')
      window.getSelection()?.removeAllRanges()
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the note.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <h2>
        <Icon name={savedNote ? 'check' : 'quote'} />
        {savedNote ? 'Quote saved' : 'Quote'}{unpaged ? ' · Document' : ` · Page ${selection.page}`}
      </h2>
      <blockquote>“{selection.exact}”</blockquote>
      {savedNote ? (
        <>
          <p role="status">Saved in {savedNote.title}</p>
          <Link className="primary" href={'/notes/' + savedNote.id}>
            Open note <Icon name="right" />
          </Link>
        </>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void saveNote()
            }}
          >
            <label>
              Save in
              <select disabled={busy} value={noteId} onChange={(e) => setNoteId(e.target.value)}>
                <option value="">New note</option>
                {notes.map((note) => (
                  <option key={note.id} value={note.id}>
                    {note.title}
                  </option>
                ))}
              </select>
            </label>
            {!noteId && (
              <label>
                Note title (optional)
                <input
                  value={noteTitle}
                  placeholder={unpaged ? 'Source title' : 'Paper title and page'}
                  disabled={busy}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
              </label>
            )}
            <label>
              Your thoughts (optional)
              <textarea
                className="field"
                value={comment}
                rows={3}
                disabled={busy}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
            <button disabled={busy}>{busy ? 'Saving…' : 'Save to notebook'}</button>
          </form>
        </>
      )}
      <button
        className="action"
        disabled={busy}
        onClick={() => {
          window.getSelection()?.removeAllRanges()
          clear()
          setComment('')
          setNoteTitle('')
          setError('')
        }}
      >
        {savedNote ? 'Keep reading' : 'Clear selection'}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
