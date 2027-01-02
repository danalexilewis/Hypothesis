'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Preview =
  | { status: 'ready'; token: string; title: string | null; abstract: string | null; pages: number; sparsePages: number[] }
  | { status: string; message: string }

/** Opt-in retrieval for a selected finding. The caller retains its local-file import option. */
export function RemotePaper({
  url,
  copy,
  discoveryKey,
  approvedTitle,
  onAdded,
  researchKey,
  onLocal,
  linkedFinding = false,
}: {
  linkedFinding?: boolean
  copy?: import('./desktop-research').PaperCopy
  researchKey?: string
  onLocal?: () => void
  url: string
  discoveryKey?: string
  approvedTitle?: string
  onAdded?: (referenceId: string | null, reviewSaved: boolean) => void
}) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  async function post(body: {
    action: 'preview' | 'approve' | 'discard'
    token?: string
    url?: string
    discoveryKey?: string
    approvedTitle?: string
    researchKey?: string
  }) {
    if (copy) {
      if (!window.hypothesisResearch) throw new Error('Desktop unavailable')
      return window.hypothesisResearch.pdf(body.action, body.token ?? copy.id)
    }
    const response = await fetch(`${base}/api/remote-pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error('The request failed. Choose a local PDF instead.')
    return response.json()
  }
  const token = preview && 'token' in preview ? preview.token : undefined
  useEffect(() => {
    if (!token) return
    return () => {
      void post({ action: 'discard', token }).catch(() => undefined)
    }
  }, [token])
  async function find() {
    setBusy(true)
    setPreview(null)
    setAdded(null)
    try {
      setPreview(await post({ action: 'preview', url, discoveryKey, approvedTitle, researchKey }))
    } catch {
      setPreview({ status: 'error', message: 'Could not find a PDF. Choose a local PDF instead.' })
    } finally {
      setBusy(false)
    }
  }
  // Only an explicitly opened article finding may request a public PMC
  // preview here. Never use saved providers or spend credits on arrival.
  const started = useRef(false)
  useEffect(() => {
    if (!linkedFinding || !discoveryKey || copy || started.current) return
    started.current = true
    void find()
  }, [linkedFinding, discoveryKey, copy])
  async function approve(token: string) {
    setBusy(true)
    try {
      const result = await post({ action: 'approve', token })
      if (result.status === 'approved' && ['study', 'unchanged'].includes(result.result?.decision)) {
        setPreview(null)
        setAdded(
          (result.result.decision === 'unchanged'
            ? 'This paper is already in your library.'
            : 'Paper added to your library.') +
            (result.result.reviewSaved === false
              ? ' The finding could not be marked as reviewed; it remains in your list.'
              : ''),
        )
        onAdded?.(result.result.id ?? null, result.result.reviewSaved !== false)
      } else
        setPreview({
          status: 'error',
          message: result.message || 'This PDF could not be added. Choose a local PDF instead.',
        })
    } catch {
      setPreview({ status: 'error', message: 'Could not add this PDF. Choose a local PDF instead.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="Find a public PDF" className="remote-paper">
      {!copy && (
        <>
          <h2>Find a public PDF</h2>
          <p>
            Search the PMC public dataset for this paper. The PDF is checked before its contents are shown or saved.
          </p>
        </>
      )}
      <button type="button" onClick={find} disabled={busy || !!token}>
        {busy
          ? preview?.status === 'ready'
            ? 'Adding and indexing…'
            : 'Checking PDF…'
          : copy
            ? copy.metered
              ? 'Use allowance and preview'
              : 'Preview PDF'
            : 'Find public PDF'}
      </button>
      {preview?.status === 'ready' && 'token' in preview && (
        <div>
          <h3>Review PDF</h3>
          {copy && <p>Check the title and version against the citation before adding this copy.</p>}
          {approvedTitle && <p>Library title: {approvedTitle}</p>}
          <p>
            {preview.title || 'Title unavailable'} · {preview.pages} pages
          </p>
          {'sparsePages' in preview && preview.sparsePages.length > 0 && (
            <p className="banner">
              Little or no selectable text on {preview.sparsePages.length === 1 ? 'page' : 'pages'}{' '}
              {preview.sparsePages.join(', ')}. The patient data check cannot read images there. Check before adding.
            </p>
          )}
          <h4>Abstract from PDF</h4>
          <p>{preview.abstract || 'No abstract was found in the text layer.'}</p>
          <button type="button" disabled={busy} onClick={() => void approve(preview.token)}>
            Approve and add PDF
          </button>{' '}
          <button type="button" className="secondary" disabled={busy} onClick={() => setPreview(null)}>
            Cancel
          </button>
        </div>
      )}
      {preview && preview.status !== 'ready' && 'message' in preview && (
        <p role="status">
          {preview.message}
          {preview.status === 'unavailable' && ' Access may require a subscription.'}
        </p>
      )}
      {added && <p role="status">{added}</p>}
      {!copy && (
        <p>
          {onLocal ? (
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => {
                setPreview(null)
                onLocal()
              }}
            >
              Choose a local PDF
            </button>
          ) : (
            <Link href="/import">Choose a local PDF</Link>
          )}
        </p>
      )}
    </section>
  )
}
