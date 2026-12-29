'use client'

import Link from 'next/link'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Preview = { status: 'ready'; token: string; title: string | null; abstract: string | null; pages: number } | { status: string; message: string }

/** Opt-in retrieval for a selected finding. The caller retains its local-file import option. */
export function RemotePaper({ url, discoveryKey, approvedTitle, onAdded }: { url: string; discoveryKey?: string; approvedTitle?: string; onAdded?: (referenceId: string | null, reviewSaved: boolean) => void }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  async function post(body: object) {
    const response = await fetch(`${base}/api/remote-pdf`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error('The request failed. Choose a local PDF instead.')
    return response.json()
  }
  async function find() {
    setBusy(true); setPreview(null); setAdded(null)
    try { setPreview(await post({ action: 'preview', url, discoveryKey, approvedTitle })) }
    catch { setPreview({ status: 'error', message: 'Could not find a PDF. Choose a local PDF instead.' }) }
    finally { setBusy(false) }
  }
  async function approve(token: string) {
    setBusy(true)
    try {
      const result = await post({ action: 'approve', token })
      if (result.status === 'approved' && ['study', 'unchanged'].includes(result.result?.decision)) {
        setPreview(null); setAdded((result.result.decision === 'unchanged' ? 'This paper is already in your library.' : 'Paper added to your library.') + (result.result.reviewSaved === false ? ' The finding could not be marked as reviewed; it remains in your list.' : ''))
        onAdded?.(result.result.id ?? null, result.result.reviewSaved !== false)
      } else setPreview({ status: 'error', message: result.message || 'This PDF could not be added. Choose a local PDF instead.' })
    } catch { setPreview({ status: 'error', message: 'Could not add this PDF. Choose a local PDF instead.' }) }
    finally { setBusy(false) }
  }
  return <section aria-label="Find a public PDF" className="remote-paper">
    <h2>Find a public PDF</h2>
    <p>Search the PMC public dataset for this paper. The PDF is checked before its contents are shown or saved.</p>
    <button type="button" onClick={find} disabled={busy}>{busy ? 'Checking PDF…' : 'Find public PDF'}</button>
    {preview?.status === 'ready' && 'token' in preview && <div>
      <h3>Review PDF</h3>
      {approvedTitle && <p>Library title: {approvedTitle}</p>}
      <p>{preview.title || 'Title unavailable'} · {preview.pages} pages</p>
      <h4>Abstract from PDF</h4><p>{preview.abstract || 'No abstract was found in the text layer.'}</p>
      <button type="button" disabled={busy} onClick={() => void approve(preview.token)}>Approve and add PDF</button>
    </div>}
    {preview && preview.status !== 'ready' && 'message' in preview && <p role="status">{preview.message} Access may require a subscription.</p>}
    {added && <p role="status">{added}</p>}
    <p><Link href="/import">Choose a local PDF</Link></p>
  </section>
}
