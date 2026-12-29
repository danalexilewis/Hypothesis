'use client'

import { useEffect, useRef, useState } from 'react'
import styles from './torrent-paper.module.css'
import { SharedSourceDetails } from './shared-source-details'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Finding = { key: string; title: string; url: string }
type Preview = { status: 'ready'; kind: 'paper' | 'note'; title: string; body: string; sourceSha256?: string; sourceFormat?: 'pdf' | 'markdown' | 'text' | 'docx'; citation?: { url?: string; source?: string; publishedAt?: string } }
type Reply = { status: string; id?: string; progress?: number; message?: string; retryable?: boolean; kind?: 'paper' | 'note'; title?: string; body?: string; sourceSha256?: string; sourceFormat?: 'pdf' | 'markdown' | 'text' | 'docx'; citation?: { url?: string; source?: string; publishedAt?: string }; result?: { id: string; kind: 'paper' | 'note'; decision: string; indexUpdated: boolean; reviewSaved: boolean } }

async function post(body: object): Promise<Reply> {
  const response = await fetch(`${base}/api/torrent-markdown`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json() as Reply
  if (!response.ok) throw new Error(result.message || 'The download could not be started.')
  return result
}

/** Receive a screened Markdown item for explicit review. */
export function TorrentMarkdown({ finding }: { finding?: Finding }) {
  const [magnet, setMagnet] = useState(finding?.url ?? '')
  const [id, setId] = useState<string | null>(null)
  const [view, setView] = useState<{ status: string; progress: number } | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const activeId = useRef<string | null>(null)
  const mounted = useRef(false)
  const approving = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (activeId.current && !approving.current) void post({ action: 'cancel', id: activeId.current }).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    if (!id || preview) return
    let active = true, pending = false
    async function poll() {
      if (pending || document.visibilityState !== 'visible') return
      pending = true
      try {
        const result = await post({ action: 'status', id })
        if (!active) return
        setView({ status: result.status, progress: Math.max(0, Math.min(1, result.progress ?? 0)) })
        if (result.status === 'ready') {
          const screened = await post({ action: 'preview', id })
          if (!active) return
          if (screened.status !== 'ready' || (screened.kind !== 'paper' && screened.kind !== 'note') || typeof screened.title !== 'string' || typeof screened.body !== 'string') throw new Error(screened.message || 'The Markdown could not be previewed.')
          setPreview({ status: 'ready', kind: screened.kind, title: screened.title, body: screened.body, sourceSha256: screened.sourceSha256, sourceFormat: screened.sourceFormat, citation: screened.citation })
        } else if (result.status === 'error') {
          await post({ action: 'cancel', id }).catch(() => undefined)
          if (active) { activeId.current = null; setId(null); setView(null); setMessage('This download could not be received and screened. Try another source.') }
        }
      } catch {
        if (active) setMessage('Could not check download progress. You can cancel and try again.')
      } finally { pending = false }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 1500)
    return () => { active = false; window.clearInterval(timer) }
  }, [id, preview])

  async function start() {
    if (!magnet.trim()) { setMessage('Enter a magnet identifier first.'); return }
    setBusy(true); setMessage('')
    try {
      const result = await post({ action: 'start', magnet: magnet.trim(), ...(finding ? { discoveryKey: finding.key, findingTitle: finding.title } : {}) })
      if (result.status !== 'started' || !result.id) throw new Error(result.message || 'The download could not be started.')
      if (!mounted.current) { void post({ action: 'cancel', id: result.id }).catch(() => undefined); return }
      activeId.current = result.id; setId(result.id); setView({ status: 'downloading', progress: 0 })
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The download could not be started.') }
    finally { if (mounted.current) setBusy(false) }
  }

  async function cancel() {
    if (!id) return
    setBusy(true)
    try {
      const result = await post({ action: 'cancel', id })
      if (result.status !== 'cancelled') throw new Error(result.message || 'The download could not be cancelled.')
      activeId.current = null; setId(null); setView(null); setPreview(null); setMessage('Download cancelled.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The download could not be cancelled.') }
    finally { setBusy(false) }
  }

  async function approve() {
    if (!id) return
    approving.current = true; setBusy(true); setMessage('Adding and indexing the item…')
    try {
      const result = await post({ action: 'approve', id })
      if (result.status !== 'approved' || !result.result) {
        if (!result.retryable) { void post({ action: 'cancel', id }).catch(() => undefined); activeId.current = null; setId(null); setView(null); setPreview(null) }
        setMessage(result.message || 'The Markdown could not be added.')
        return
      }
      activeId.current = null; setId(null); setView(null); setPreview(null)
      setMessage(result.result.decision === 'unchanged' ? 'This item is already in your library.' : `Item added to your library.${result.result.indexUpdated ? '' : ' Search needs attention.'}${result.result.reviewSaved ? '' : ' The finding could not be cleared.'}`)
    } catch (error) {
      void post({ action: 'cancel', id }).catch(() => undefined)
      activeId.current = null; setId(null); setView(null); setPreview(null)
      setMessage('The app could not confirm whether this item was added. Check your library before trying again.')
    } finally { approving.current = false; if (mounted.current) setBusy(false) }
  }

  return <section aria-label="Receive network Markdown" className={styles.root}>
    <h2>Receive network Markdown</h2>
    <p>Enter a magnet for a shared Markdown paper or note. Original files and figures are not included. Peers may see your IP address.</p>
    <p>The sender’s source and provenance cannot be independently verified. Review the complete text before adding it; automatic screening can miss sensitive details.</p>
    <label className={styles.field}>Magnet identifier<input className="field" value={magnet} onChange={event => setMagnet(event.target.value)} disabled={busy || Boolean(id) || Boolean(finding)} maxLength={4096} placeholder="magnet:?xt=urn:btih:…" /></label>
    {!id && <button type="button" disabled={busy} onClick={() => void start()}>Download for review</button>}
    {id && !preview && <div className={styles.progress}><p role="status">{view?.status === 'screening' ? 'Screening Markdown…' : 'Finding peers and downloading…'}</p><progress value={view?.progress ?? 0} max={1} aria-label="Download progress" /> <button type="button" className="secondary" disabled={busy} onClick={() => void cancel()}>Cancel download</button></div>}
    {id && preview && <div className={styles.preview}>
      <h3>Review incoming {preview.kind}</h3><p><strong>{preview.title}</strong></p>
      <p>This text was supplied by a peer. Its source and fidelity to any original paper are unverified.</p>
      <SharedSourceDetails sourceFormat={preview.sourceFormat} sourceSha256={preview.sourceSha256} citation={preview.citation} />
      <pre className={styles.abstract} style={{ overflowWrap: 'anywhere' }}>{preview.body}</pre>
      <div className={styles.actions}><button type="button" disabled={busy} onClick={() => void approve()}>Approve and add</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => void cancel()}>Discard</button></div>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>
}
