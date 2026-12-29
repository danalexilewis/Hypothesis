'use client'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './icon'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Project = { slug: string; title: string }

async function post<T>(route: string, data: object): Promise<T> {
  const response = await fetch(base + '/api/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.message || 'Check your selection and try again.')
  return payload
}

export function QuoteSaver({
  referenceId,
  notes,
  related,
  sourceSha256,
  unpaged = false,
  updatedAt,
  source,
  project,
  projects,
  children,
}: {
  referenceId: string
  sourceSha256: string
  unpaged?: boolean
  notes: { id: string; title: string; revision: string }[]
  related: { id: string; title: string }[]
  updatedAt?: string
  source: number | null
  project?: string
  projects: Project[]
  children: ReactNode
}) {
  const router = useRouter()
  const [noteId, setNoteId] = useState('')
  const [comment, setComment] = useState('')
  const [noteTitle, setNoteTitle] = useState('')
  const [savedNote, setSavedNote] = useState<{ id: string; title: string }>()
  const reading = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<{ exact: string; page: number; start: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const article = reading.current!
    const pages = Array.from(article.querySelectorAll<HTMLElement>('[data-page]'))
    const mark =
      article.querySelector('.annotation[data-selected=true]') ??
      (source || !window.location.hash ? article.querySelector('mark') : null)
    if (mark) mark.scrollIntoView({ block: 'center' })
    let last = 0
    function track() {
      const current =
        window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
          ? pages.at(-1)
          : (pages.find((page) => page.getBoundingClientRect().bottom > window.innerHeight * 0.32) ?? pages.at(-1))
      const page = Number(current?.dataset.page)
      if (!page || page === last) return
      last = page
      try {
        localStorage.setItem(
          'hypothesis.reading',
          JSON.stringify({ id: referenceId, page, total: pages.length, updatedAt }),
        )
      } catch {
        /* Optional on private browsers. */
      }
    }
    track()
    window.addEventListener('scroll', track, { passive: true })
    return () => window.removeEventListener('scroll', track)
  }, [referenceId, updatedAt, source])
  useEffect(() => {
    function capture() {
      if (busy) return
      const selected = window.getSelection()
      if (!selected || selected.isCollapsed || !selected.rangeCount) return
      const range = selected.getRangeAt(0)
      const start = range.startContainer.parentElement?.closest<HTMLElement>('[data-page]')
      if (!start || !reading.current?.contains(start)) return
      setSavedNote(undefined)
      const block = range.startContainer.parentElement?.closest<HTMLElement>('[data-offset]')
      const exact = selected.toString().trim()
      if (!block || !exact || !start.contains(range.endContainer) || range.intersectsNode(start.querySelector('h2')!)) {
        setError(unpaged ? 'Select text within the document, excluding the heading.' : 'Select text within one page, excluding the page number.')
        setSelection(null)
        return
      }
      setError('')
      const prefix = range.cloneRange()
      prefix.selectNodeContents(block)
      prefix.setEnd(range.startContainer, range.startOffset)
      const raw = selected.toString()
      const offset = Number(block.dataset.offset) + prefix.toString().length + raw.length - raw.trimStart().length
      setSelection({ exact, page: Number(start.dataset.page), start: offset })
    }
    document.addEventListener('selectionchange', capture)
    return () => document.removeEventListener('selectionchange', capture)
  }, [busy, unpaged])
  // Keep the passage visible when focus moves to the project picker.
  useEffect(() => {
    if (!selection || !CSS.highlights) return
    const selected = window.getSelection()
    if (!selected?.rangeCount || !reading.current?.contains(selected.anchorNode)) return
    CSS.highlights.set('passage', new Highlight(selected.getRangeAt(0).cloneRange()))
    return () => {
      CSS.highlights.delete('passage')
    }
  }, [selection])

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
    <div className="columns reader">
      <div ref={reading} className="reading">
        {children}
      </div>
      <aside className={'margin-note saver' + (selection || error ? ' selecting' : '')}>
        {selection ? (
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
                setSelection(null)
                          setSavedNote(undefined)
                setComment('')
                setNoteTitle('')
                setError('')
              }}
            >
              {savedNote ? 'Keep reading' : 'Clear selection'}
            </button>
          </>
        ) : (
          <>
            {source && project ? (
              <>
                <h2>
                  <Icon name="check" /> {unpaged ? 'Source · Document' : `Source · Page ${source}`}
                </h2>
                <p>
                  The highlighted passage matches the quote saved in{' '}
                  {projects.find((p) => p.slug === project)?.title ?? project}.
                </p>
              </>
            ) : (
              <>
                <h2>
                  <Icon name="quote" /> Highlight a passage
                </h2>
                <p>{unpaged ? 'Select words in the document' : 'Select words on one page'} to save a quote in your notebook. Click a highlight to reopen its note.</p>
              </>
            )}
          </>
        )}
        {!selection && related.length > 0 && (
          <div className="related">
            <h2>Notes on this paper</h2>
            {related.map((n) => (
              <Link className="action" key={n.id} href={'/notes/' + n.id}>
                {n.title} <Icon name="right" />
              </Link>
            ))}
          </div>
        )}
        {error && (
          <p role="alert">
            {error}{' '}
            {!selection && (
              <button className="action" onClick={() => setError('')}>
                Dismiss
              </button>
            )}
          </p>
        )}
      </aside>
    </div>
  )
}
