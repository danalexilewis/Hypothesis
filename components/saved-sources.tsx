'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { RemotePaper } from './remote-paper'
import type { CopyResult, ResearchStatus, Provider } from './desktop-research'
import styles from './research-search.module.css'

const versions = {
  published: 'Published version',
  accepted: 'Accepted manuscript',
  submitted: 'Preprint',
  unknown: 'Version unknown',
}

export function SavedSources({
  doi,
  pmid,
  onAdded,
  onSearch,
  onAvailable,
}: {
  doi?: string
  pmid?: string
  onSearch: () => void
  onAvailable: (available: boolean) => void
  onAdded: (id: string | null) => void
}) {
  const [status, setStatus] = useState<ResearchStatus>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<CopyResult>()
  const [selected, setSelected] = useState<string>()
  useEffect(() => {
    let live = true
    window.hypothesisResearch
      ?.settings('status')
      .then(({ status }) => {
        if (live) {
          setStatus(status)
          onAvailable(status.openalex === 'ready' || (!!doi && status.unpaywall === 'ready'))
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [doi, onAvailable])
  if (!status) return null
  const providers: Provider[] = []
  if (doi && status.unpaywall === 'ready') providers.push('unpaywall')
  if (status.openalex === 'ready') providers.push('openalex')
  async function search() {
    onSearch()
    setBusy(true)
    setSelected(undefined)
    setResult(undefined)
    try {
      setResult(await window.hypothesisResearch!.lookup({ doi, pmid }, providers))
    } catch {
      setResult({ copies: [], errors: ['Saved sources are unavailable. Try again later.'] })
    } finally {
      setBusy(false)
    }
  }
  const copy = result?.copies.find((c) => c.id === selected)
  const names = providers.map((p): string => (p === 'openalex' ? 'OpenAlex' : 'Unpaywall'))
  if (doi) names.push('CORE')
  const destination = new Intl.ListFormat('en').format(names)
  return (
    <div className={styles.saved}>
      {!!providers.length && (
        <>
          <h3>Find full text</h3>
          <p>
            Send {doi ? 'DOI ' + doi : 'PMID ' + pmid} to {destination}.{' '}
            {providers.includes('unpaywall') ? 'Unpaywall also receives your saved email. ' : ''}Your notes and question
            stay here.
          </p>
          <button type="button" disabled={busy || !!copy} onClick={search}>
            {busy ? 'Looking for copies…' : 'Search for copies'}
          </button>
        </>
      )}
      {(status.openalex === 'locked' || status.unpaywall === 'locked') && (
        <p role="status">
          A saved connection is locked. <Link href="/settings?view=research">Review research sources</Link>
        </p>
      )}
      {result && (
        <div aria-live="polite">
          {result.errors.map((message) => (
            <p key={message}>{message}</p>
          ))}
          {!result.copies.length && <p>No open copies found through saved sources. Try PubMed and Europe PMC below.</p>}
          {result.copies.length > 0 && (
            <h4>
              {copy
                ? 'Selected copy'
                : result.copies.length === 1
                  ? 'One location'
                  : result.copies.length + ' locations'}
            </h4>
          )}
          {(copy ? [copy] : result.copies).map((c) => (
            <div key={c.id} className={styles.copy}>
              <b>{versions[c.version]}</b>
              <p className="meta">
                {c.host} · {c.provider === 'openalex' ? 'OpenAlex' : 'Unpaywall'} · {c.license || 'Licence unknown'}
              </p>
              {c.version === 'submitted' && (
                <p>This version may not have been peer reviewed. Confirm it matches the cited work.</p>
              )}
              {c.version === 'accepted' && <p className="meta">Pagination may differ from the journal edition.</p>}
              {c.metered && <p>This download uses your OpenAlex allowance and may spend prepaid credit.</p>}
              {c.landing && (
                <a href={c.landing} target="_blank" rel="noreferrer">
                  Open {new URL(c.landing).hostname} ↗
                </a>
              )}
              {c.downloadable &&
                (!copy ? (
                  <button type="button" className="action" onClick={() => setSelected(c.id)}>
                    Select copy
                  </button>
                ) : (
                  <>
                    <RemotePaper copy={copy} url="" onAdded={onAdded} />
                    <button type="button" className="action" onClick={() => setSelected(undefined)}>
                      Back to copies
                    </button>
                  </>
                ))}
              {!c.downloadable && (
                <p className="meta">If a PDF is available, download it and choose the local file below.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
