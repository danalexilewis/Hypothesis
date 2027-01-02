'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import type { ResearchItem } from '@/src/core/research'
import { ImportForms } from './import-forms'
import { RemotePaper } from './remote-paper'
import styles from './research-search.module.css'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const providers = { pubmed: 'PubMed', europepmc: 'Europe PMC' }
type ResponseData = { items: ResearchItem[]; errors: string[] }

export function ResearchSearch({ query }: { query: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [terms, setTerms] = useState(query)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<ResponseData & { q: string; sources: string[] }>()
  const [selected, setSelected] = useState('')
  const [local, setLocal] = useState(false)
  const pending = useRef<AbortController | null>(null)

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const sources = new FormData(event.currentTarget).getAll('provider').map(String)
    if (!sources.length || !terms.trim()) {
      setError('Enter search terms and choose at least one source.')
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    setResults(undefined)
    setSelected('')
    try {
      const response = await fetch(base + '/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: terms.trim(), providers: sources }),
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.errors?.[0] || 'Check the search terms and try again.')
      if (!controller.signal.aborted) setResults({ ...data, q: terms.trim(), sources })
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : 'Could not reach the sources. Try again.')
    } finally {
      if (pending.current === controller) setBusy(false)
    }
  }
  function added(id: string | null) {
    if (!id || !results) return
    setOpen(false)
    setResults(undefined)
    setSelected('')
    router.push('/?' + new URLSearchParams({ q: results.q, scope: 'references', added: id }))
  }
  return (
    <section className={styles.research} data-open={open} aria-label="New research">
      <button
        type="button"
        className="action"
        aria-expanded={open}
        aria-controls="research-panel"
        onClick={() => {
          if (!open && !results) setTerms(document.querySelector<HTMLInputElement>('#library-query')?.value ?? query)
          if (open) {
            pending.current?.abort()
            setSelected('')
          }
          setOpen(!open)
        }}
      >
        {open ? 'Close new research' : 'Find new papers'} <span aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      <div id="research-panel" hidden={!open}>
        <form className={styles.form} onSubmit={search}>
          <h2>New research</h2>
          <label htmlFor="research-terms">Only these terms go to the selected sources.</label>
          <div className={styles.fields}>
            <input
              className="field"
              id="research-terms"
              type="search"
              required
              value={terms}
              maxLength={1000}
              disabled={busy}
              onChange={(e) => setTerms(e.target.value)}
            />
            <button disabled={busy}>{busy ? 'Searching…' : 'Search online'}</button>
          </div>
          <div className="row">
            {Object.entries(providers).map(([id, name]) => (
              <label className="check" key={id}>
                <input type="checkbox" name="provider" defaultChecked value={id} disabled={busy} /> {name}
              </label>
            ))}
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
        {results && (
          <>
            <div className="row">
              <p role="status">
                {results.items.length
                  ? results.items.length + (results.items.length === 1 ? ' result' : ' results')
                  : results.errors.length === results.sources.length
                    ? 'Search unavailable'
                    : 'No matches'}{' '}
                for “{results.q}”
              </p>
              <Link
                className="action"
                href={'/searches?' + new URLSearchParams({ q: results.q, providers: results.sources.join(',') })}
              >
                Save this search
              </Link>
            </div>
            {results.errors.map((message) => (
              <p role="alert" key={message}>
                {message}
              </p>
            ))}
            {results.items.map((item) => (
              <article key={item.key} className={styles.item}>
                <div className="meta">
                  {item.links.map((link) => (
                    <a key={link.kind + link.id} href={link.url} target="_blank" rel="noreferrer">
                      {providers[link.kind]} ↗{' '}
                    </a>
                  ))}{' '}
                  {item.publishedAt?.slice(0, 10)}
                </div>
                <h2>{item.title}</h2>
                <p className="meta">{item.summary}</p>
                {item.matchedTitle.length > 0 && (
                  <p>
                    Title matches <b>{item.matchedTitle.join(', ')}</b>
                  </p>
                )}
                {item.matchedAbstract.length > 0 && (
                  <p>
                    Abstract matches <b>{item.matchedAbstract.join(', ')}</b>
                  </p>
                )}
                {item.abstract ? (
                  <details>
                    <summary>Read abstract</summary>
                    <p>{item.abstract}</p>
                  </details>
                ) : (
                  <p className="meta">Abstract unavailable</p>
                )}
                {item.knownId ? (
                  <Link className="action" href={'/references/' + item.knownId}>
                    In your library · Open paper
                  </Link>
                ) : (
                  <button
                    className="action"
                    aria-expanded={selected === item.key}
                    onClick={() => {
                      setLocal(false)
                      setSelected(selected === item.key ? '' : item.key)
                    }}
                  >
                    {selected === item.key ? 'Close preview' : 'Get full text'}
                  </button>
                )}
                {selected === item.key && (
                  <div className={styles.review}>
                    <RemotePaper
                      researchKey={item.key}
                      url={item.url}
                      approvedTitle={item.title}
                      onAdded={added}
                      onLocal={() => setLocal(true)}
                    />
                    {local && (
                      <ImportForms
                        inbox={false}
                        canRepair={false}
                        research={{ key: item.key, title: item.title, onAdded: added }}
                      />
                    )}
                  </div>
                )}
              </article>
            ))}
          </>
        )}
      </div>
    </section>
  )
}
