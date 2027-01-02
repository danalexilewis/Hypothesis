'use client'

import { useState, type FormEvent } from 'react'
import type { CrossrefCandidate } from '@/src/core/crossref'
import { citationFields } from './citation-fields'
import styles from './crossref-match.module.css'

const prefix = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Props = { entry: string; sourceSha256: string; reference: string; returnTo: string; undoDoi?: string }

async function post(path: string, payload: object) {
  const response = await fetch(prefix + '/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.message || 'Request failed. Please try again.')
  return result
}

export function CrossrefMatch({ entry, sourceSha256, reference, returnTo, undoDoi }: Props) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cooling, setCooling] = useState(false)
  const [message, setMessage] = useState('')
  const [results, setResults] = useState<CrossrefCandidate[]>([])
  const fields = citationFields(reference)
  const identity = { entry, sourceSha256 }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setCooling(true)
    setTimeout(() => setCooling(false), 1100)
    const values = new FormData(event.currentTarget)
    setBusy(true)
    setResults([])
    setMessage('Searching Crossref…')
    try {
      const { items, message } = await post('crossref', {
        ...identity,
        title: values.get('title'),
        author: values.get('author'),
        year: values.get('year'),
      })
      setResults(items)
      setMessage(
        items.length
          ? 'Compare the original citation with each result before confirming.'
          : message || 'No matches found. Try fewer words or leave this citation unmatched.',
      )
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Crossref is unavailable.')
    } finally {
      setBusy(false)
    }
  }

  async function change(key?: string) {
    if (busy) return
    setBusy(true)
    setMessage(undoDoi ? 'Removing match…' : 'Saving match…')
    try {
      const { state, workId } = await post('crossref-match', { ...identity, ...(undoDoi ? { undoDoi } : { key }) })
      const url = new URL(prefix + returnTo, location.origin)
      url.searchParams.set('filter', state)
      url.searchParams.set('work', workId)
      url.hash = 'citation-' + entry
      // Reload the authoritative grouping, including when undoing a previous match.
      location.replace(url.href)
    } catch (error) {
      setBusy(false)
      setMessage(error instanceof Error ? error.message : 'Reload and check this citation.')
    }
  }

  if (undoDoi)
    return (
      <div className={styles.undo}>
        <p className="meta">You matched this entry to DOI {undoDoi}.</p>
        <p>{reference}</p>
        <button type="button" className="action" disabled={busy} onClick={() => change()}>
          Undo DOI match
        </button>
        <span role="status">{message}</span>
      </div>
    )
  return (
    <div className={open ? styles.open : undefined}>
      <button
        type="button"
        className="action"
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          setResults([])
          setMessage('')
          setOpen(!open)
        }}
      >
        {open ? 'Close DOI search' : 'Find DOI'}
      </button>
      {open && (
        <section className={styles.panel} aria-label="Find DOI with Crossref">
          <h4>Which paper is this?</h4>
          <p>Check these details. Crossref receives only the fields below when you search.</p>
          <form
            onSubmit={search}
            onChange={() => {
              setMessage('')
              setResults([])
            }}
          >
            <label>
              Article title
              <input
                className="field"
                name="title"
                defaultValue={fields.title}
                required
                maxLength={1000}
                disabled={busy}
              />
            </label>
            <div className={styles.fields}>
              <label>
                Author
                <input className="field" name="author" defaultValue={fields.author} maxLength={250} disabled={busy} />
              </label>
              <label>
                Year
                <input
                  className="field"
                  name="year"
                  defaultValue={fields.year}
                  maxLength={4}
                  pattern="[0-9]{4}"
                  inputMode="numeric"
                  disabled={busy}
                />
              </label>
            </div>
            <button type="submit" disabled={busy || cooling}>
              Search Crossref
            </button>
          </form>
          <p role="status">{message}</p>
          {results.length > 0 && (
            <div className={styles.compare}>
              <div className={styles.original}>
                <b>Original reference</b>
                <p>{reference}</p>
                {/\b(?:arxiv|biorxiv|medrxiv|preprint)\b/i.test(reference) && (
                  <p className="banner">
                    This citation mentions a preprint. A journal or conference paper with the same title may be a
                    different version.
                  </p>
                )}
              </div>
              <div>
                <b>Crossref results</b>
                {results.map((item) => (
                  <section key={item.key} className={styles.result} aria-label={item.title}>
                    <h4>{item.title}</h4>
                    <p>{item.authors || 'Authors unavailable'}</p>
                    <p className="meta">
                      {item.venue || 'Venue unavailable'} · {item.year || 'Year unavailable'}
                    </p>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={'https://doi.org/' + encodeURIComponent(item.doi).replace('%2F', '/')}
                    >
                      {item.doi} ↗
                    </a>
                    {item.warnings.map((warning) => (
                      <p className="banner" key={warning}>
                        {warning}
                      </p>
                    ))}
                    <div>
                      <button className="secondary" type="button" disabled={busy} onClick={() => change(item.key)}>
                        Confirm DOI
                      </button>
                    </div>
                  </section>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
