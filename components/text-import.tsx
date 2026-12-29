'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './icon'
import styles from './import-forms.module.css'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Preview = { status: 'ready'; token: string; title: string; body: string; format: 'markdown' | 'text' | 'docx'; size: number; limitations?: string }
type Reply = Preview | { status: 'approved'; result: { id: string; title: string; decision: 'added' | 'unchanged'; indexUpdated: boolean } } | { status: string; message?: string }

async function request(body: object): Promise<Reply> {
  const response = await fetch(`${base}/api/text-preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json() as Reply
  if (!response.ok) throw new Error('message' in result && result.message || 'The request could not be completed.')
  return result
}

export function TextImport() {
  const router = useRouter()
  const [desktop, setDesktop] = useState(false)
  const [path, setPath] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const active = useRef<string | null>(null)
  const mounted = useRef(false)
  const approving = useRef(false)

  useEffect(() => {
    mounted.current = true
    setDesktop(Boolean(window.hypothesisDesktop?.chooseText))
    return () => {
      mounted.current = false
      if (active.current && !approving.current) void request({ action: 'cancel', token: active.current }).catch(() => undefined)
    }
  }, [])

  async function discard() {
    const token = active.current
    active.current = null
    setPreview(null)
    if (token) await request({ action: 'cancel', token }).catch(() => undefined)
  }

  async function review(file: string) {
    if (!file.trim()) { setMessage('Choose a Markdown, text, or Word (.docx) file first.'); return }
    setBusy(true); setMessage('Checking the file…'); setAdded(null)
    await discard()
    try {
      const result = await request({ action: 'preview', path: file })
      if (result.status !== 'ready' || !('token' in result) || typeof result.token !== 'string' || typeof result.title !== 'string' || typeof result.body !== 'string' || (result.format !== 'markdown' && result.format !== 'text' && result.format !== 'docx') || typeof result.size !== 'number') throw new Error('message' in result && result.message || 'The file could not be previewed.')
      if (!mounted.current) { void request({ action: 'cancel', token: result.token }).catch(() => undefined); return }
      active.current = result.token
      setPreview(result); setTitle(result.title); setMessage('')
    } catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : 'The file could not be previewed.') }
    finally { if (mounted.current) setBusy(false) }
  }

  const previewPanel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (preview) previewPanel.current?.focus()
  }, [preview])

  async function choose() {
    const selected = await window.hypothesisDesktop?.chooseText?.().catch(() => null)
    if (selected) await review(selected)
  }

  async function approve() {
    const token = active.current
    if (!token) return
    approving.current = true; setBusy(true); setMessage('Adding and indexing the document…')
    try {
      const result = await request({ action: 'approve', token, title })
      if (result.status !== 'approved' || !('result' in result)) {
        active.current = null; setPreview(null)
        setMessage(`${'message' in result && result.message || 'The document could not be added.'} Preview the file again to retry.`)
        return
      }
      active.current = null
      if (!mounted.current) return
      setPreview(null); setAdded(result.result.id)
      setMessage(`${result.result.decision === 'unchanged' ? 'This document is already in your library.' : 'Document added to your library.'}${result.result.indexUpdated ? '' : ' Search needs attention.'}`)
      router.refresh()
    } catch {
      void request({ action: 'cancel', token }).catch(() => undefined)
      active.current = null
      if (mounted.current) { setPreview(null); setMessage('The app could not confirm whether the document was added. Check your library before trying again.') }
    } finally { approving.current = false; if (mounted.current) setBusy(false) }
  }

  return <>
    <section className={styles.panel} aria-labelledby="choose-text">
      <h2 id="choose-text">Choose Markdown, text, or Word (.docx)</h2>
      <p>Review the local file before adding it to your library. Markdown and text files can be up to 4 MiB; Word support is for .docx files up to 20 MiB.</p>
      {desktop ? <button type="button" disabled={busy} onClick={() => void choose()}><Icon name="plus" /> Choose Markdown, text, or Word (.docx)</button>
        : <form className={styles.inline} onSubmit={event => { event.preventDefault(); void review(path) }}><label>Markdown, text, or Word (.docx) path<input className="field" value={path} onChange={event => setPath(event.target.value)} placeholder="/path/to/document.md" /></label><button disabled={busy}>Preview file</button></form>}
    </section>
    {preview && <section ref={previewPanel} tabIndex={-1} className={styles.preview} aria-labelledby="text-preview-title">
      <div className={styles.previewHeader}><div><p className={styles.label}>Ready to review</p><h2 id="text-preview-title">Review document</h2></div><button type="button" className="secondary" disabled={busy} onClick={() => { void discard(); setMessage('Preview discarded.') }}>Close</button></div>
      <label>Title<input className="field" value={title} onChange={event => setTitle(event.target.value)} maxLength={1000} /></label>
      <p className={styles.meta}>{preview.format === 'markdown' ? 'Markdown' : preview.format === 'docx' ? 'Word (.docx)' : 'Plain text'} · {preview.size.toLocaleString()} bytes · {preview.format === 'docx' ? 'Extracted text screened' : 'Full file screened'}</p>
      <p className={styles.meta}>Automatic screening can miss sensitive details. Review the complete text and do not add patient records.</p>
      {preview.format === 'docx' && <p className={styles.meta}>The original Word document stays on this computer. {preview.limitations ?? 'Images are not shown or OCR-screened, and layout and tables may be simplified.'} Review the original document as well as the text below before approval.</p>}
      <h3>{preview.format === 'docx' ? 'Extracted text' : 'Complete source text'}</h3><pre className={styles.abstract} style={{ overflowWrap: 'anywhere' }}>{preview.body}</pre>
      <button type="button" onClick={() => void approve()} disabled={busy}>Approve and add</button>
    </section>}
    {message && <p role="status" className="banner">{message} {added && <Link href={'/references/' + added}>Open document</Link>}</p>}
  </>
}
