'use client'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CitedDocument } from './cited-document'
import { documentText, editText, insertQuote, sourceLink, type Quote } from './citations'
import { Icon } from './icon'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

export function ProjectEditor({
  slug,
  body,
  quotes,
  titles,
}: {
  slug: string
  body: string
  quotes: Quote[]
  titles: Record<string, string>
}) {
  const router = useRouter()
  const editor = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => editText(body.replace(/^\n+/, ''), quotes))
  const [editing, setEditing] = useState(!text.trim())
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function insert(q: Quote, number: number) {
    const area = editor.current
    const result = insertQuote(text, q, number, area?.selectionStart ?? text.length, area?.selectionEnd ?? text.length)
    setText(result.text)
    setEditing(true)
    setMessage('Inserted. Save the draft to keep this citation.')
    requestAnimationFrame(() => {
      editor.current?.focus()
      editor.current?.setSelectionRange(result.cursor, result.cursor)
    })
  }

  async function save() {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch(base + '/api/project-document', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ slug, body: documentText(text, quotes) }),
      })
      if (!response.ok) {
        setMessage((await response.json()).message || 'Could not save the draft.')
        return
      }
      setEditing(false)
      setMessage('Draft saved')
      router.refresh()
    } catch {
      setMessage('Could not save. Check the connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="columns project">
      <section className="document">
        <div className="between">
          <h2>Draft</h2>
          {editing ? (
            <button disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save draft'}
            </button>
          ) : (
            <button
              className="secondary"
              onClick={() => {
                setEditing(true)
                setMessage('')
              }}
            >
              Edit draft
            </button>
          )}
        </div>
        <small role="status">{message}</small>
        {editing ? (
          <textarea
            ref={editor}
            disabled={busy}
            value={text}
            aria-label="Project document"
            placeholder="Start writing or insert a saved quote…"
            onChange={(e) => {
              setText(e.target.value)
              setMessage('Unsaved changes')
            }}
          />
        ) : (
          <CitedDocument slug={slug} body={documentText(text, quotes)} quotes={quotes} />
        )}
      </section>
      <aside>
        <h2>Saved quotes</h2>
        {!quotes.length && (
          <p className="margin-note">
            Select a passage in a <Link href="/">library paper</Link> to save it here.
          </p>
        )}
        {quotes.map((q, i) => (
          <section key={q.id} className="margin-note">
            <Link className="action" href={sourceLink(slug, q)}>
              [{i + 1}] Page {q.page} <Icon name="external" size={16} />
            </Link>
            <blockquote>“{q.exact}”</blockquote>
            <small>{titles[q.referenceId] ?? q.referenceId}</small>
            <button disabled={busy} className="secondary" onClick={() => insert(q, i + 1)}>
              Insert quote and citation
            </button>
          </section>
        ))}
      </aside>
    </div>
  )
}
