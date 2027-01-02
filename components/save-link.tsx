'use client'

import { useState } from 'react'
import { post } from './local-api'
import type { SavedLink } from '@/src/core/saved-links'
import styles from './discovery-review.module.css'

export function SaveLink({ onSaved }: { onSaved: () => void }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(form: HTMLFormElement) {
    setBusy(true)
    setMessage('')
    try {
      const result = await post<SavedLink | { href: string }>('links', { url: new FormData(form).get('url') })
      if ('href' in result) {
        window.location.assign((process.env.NEXT_PUBLIC_BASE_PATH ?? '') + result.href)
        return
      }
      const { status, title } = result
      setMessage(
        status === 'saved'
          ? `Saved for review: ${title}`
          : status === 'waiting'
            ? `Already waiting for review: ${title}`
            : `Already in your library: ${title}`,
      )
      form.reset()
      onSaved()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save this link. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className={styles.link}
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault()
        void save(event.currentTarget)
      }}
    >
      <label htmlFor="save-link">Save a link to review later</label>
      <div>
        {/* The browser keeps this value, so words typed while the page loads are not lost. */}
        <input
          id="save-link"
          name="url"
          className="field"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
          maxLength={2048}
          placeholder="Hypothesis link, https:// or DOI"
        />
        <button disabled={busy}>{busy ? 'Saving…' : 'Save link'}</button>
      </div>
      <small>
        Hypothesis links open your local copy first. Missing articles are checked in Europe PMC and, for DOIs, Crossref.
        Public PMC PDFs are screened for review.
      </small>
      {message && <p role="status">{message}</p>}
    </form>
  )
}
