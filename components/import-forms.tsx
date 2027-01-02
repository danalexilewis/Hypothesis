'use client'

import { PageBar, ViewSwitch } from './page-bar'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { paperName } from '@/src/core/paper-name'
import { Icon } from './icon'
import { RemotePaper } from './remote-paper'
import { TextImport } from './text-import'
import styles from './import-forms.module.css'

declare global {
  interface Window {
    hypothesisDesktop?: {
      openPapers: () => Promise<boolean>
      choosePdf: () => Promise<string | null>
      chooseText?: () => Promise<string | null>
      chooseFolder: () => Promise<string | null>
      openPdf: (id: string) => Promise<{ ok: boolean; message?: string }>
      openSource?: (id: string) => Promise<{ ok: boolean; message?: string }>
    }
  }
}

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Candidate = { status: 'ready'; token: string; title: string | null; abstract: string | null; pages: number; sparsePages: number[]; modifiedAt?: string }
type Reply = Candidate | { status: 'refused' | 'scan' | 'error' | 'changed' | 'expired'; message: string }
type Listing = { candidates: Candidate[]; unavailable: number; nextOffset: number | null; signature: string }
type Discovery = { key: string; title: string; url: string }

export function ImportPageViews({ history, children, showHistory, finding }: {
  history: React.ReactNode
  children: React.ReactNode
  showHistory: boolean
  finding: boolean
}) {
  const [view, setView] = useState(showHistory ? 'History' : 'Add sources')
  const [opened, setOpened] = useState(!showHistory)
  const adding = view === 'Add sources'
  return <>
    <PageBar actions={finding ? <Link href="/?view=findings">Back to findings</Link> : adding
      ? <Link href="/settings?view=downloads">Folder settings</Link>
      : <Link href="/references">Browse sources</Link>}>
      <ViewSwitch label="Import views" options={['Add sources', 'History']} value={view}
        onChange={next => { setOpened(true); setView(next) }} />
    </PageBar>
    <main className="wrap narrow imports">
      <h1>{adding ? 'Import sources' : 'Import history'}</h1>
      <div hidden={!adding}>{opened && children}</div>
      {!adding && history}
    </main>
  </>
}

export function ImportForms({ inbox, canRepair, discovery, research }: { inbox: boolean; canRepair: boolean; discovery?: Discovery; research?: { key?: string; workId?: string; title: string; onAdded: (id: string | null) => void } }) {
  const router = useRouter()
  const chooseId = useId()
  const previewId = useId()
  const [desktop, setDesktop] = useState(false)
  const [folder, setFolder] = useState('')
  const [folderEdit, setFolderEdit] = useState('')
  const [file, setFile] = useState('')
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [nextOffset, setNextOffset] = useState<number | null>(null)
  const [unavailable, setUnavailable] = useState(0)
  const [selected, setSelected] = useState<Candidate | null>(null)
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [published, setPublished] = useState('')
  const [lookup, setLookup] = useState<'checking' | string | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  const previewPanel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (selected) previewPanel.current?.focus()
  }, [selected])
  const signature = useRef('')
  const checking = useRef(false)

  async function request(body: Record<string, unknown>) {
    const response = await fetch(`${base}/api/pdf-preview`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.message || 'The request could not be completed.')
    return result
  }

  async function refresh(append = false, offset = 0) {
    if (checking.current) return
    checking.current = true
    setBusy(true); setMessage('Checking downloads…')
    try {
      const result = await request({ action: 'list', offset }) as Listing
      setCandidates(current => append ? [...current, ...result.candidates] : result.candidates)
      setUnavailable(current => append ? current + result.unavailable : result.unavailable)
      setNextOffset(result.nextOffset)
      signature.current = result.signature
      setMessage('')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not check downloads.') }
    finally { checking.current = false; setBusy(false) }
  }

  useEffect(() => {
    setDesktop(Boolean(window.hypothesisDesktop?.choosePdf))
    if (research) return
    void request({ action: 'folder' }).then(result => { setFolder(result.folder); setFolderEdit(result.folder) }).catch(() => undefined)
    void refresh()
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || checking.current || !signature.current) return
      void request({ action: 'signature' }).then(result => {
        if (signature.current && result.signature !== signature.current) void refresh()
      }).catch(() => undefined)
    }, 15_000)
    return () => window.clearInterval(timer)
    // The initial folder belongs to this desktop profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function select(candidate: Candidate) {
    setSelected(candidate)
    setTitle(research?.title || discovery?.title || candidate.title || '')
    setMessage('')
    setAdded(null)
    setAuthor('')
    setPublished('')
    setLookup('checking')
    // Show what the import would record, without replacing anything typed meanwhile.
    void request({ action: 'details', token: candidate.token }).then(result => {
      if (result.title && !research?.title && !discovery?.title) setTitle(current => current === (candidate.title || '') ? result.title : current)
      if (result.author) setAuthor(current => current || result.author)
      if (result.published) setPublished(current => current || result.published)
      setLookup(result.doi ?? null)
    }).catch(() => setLookup(null))
  }

  async function preview(path: string) {
    if (!path.trim()) { setMessage('Choose a PDF first.'); return }
    setBusy(true); setMessage('Checking the entire PDF…')
    try {
      const result = await request({ action: 'preview', path }) as Reply
      if (result.status === 'ready') select(result)
      else { setSelected(null); setFile(''); setMessage(result.message) }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not preview this PDF.') }
    finally { setBusy(false) }
  }

  async function choosePdf() {
    const chosen = await window.hypothesisDesktop?.choosePdf().catch(() => null)
    if (chosen) await preview(chosen)
  }

  async function saveFolder(value: string) {
    if (!value) return
    setBusy(true)
    try {
      await request({ action: 'set-folder', path: value })
      setFolder(value); setFolderEdit(value); setSelected(null)
      await refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not choose this folder.') }
    finally { setBusy(false) }
  }

  async function chooseFolder() {
    const chosen = await window.hypothesisDesktop?.chooseFolder().catch(() => null)
    if (chosen) await saveFolder(chosen)
  }

  async function approve() {
    if (!selected) return
    setBusy(true); setMessage('Adding and indexing the paper…')
    try {
      const result = await request({ action: 'approve', token: selected.token, title, author, published, discovery: discovery?.key, researchKey: research?.key, workId: research?.workId }) as
        | { status: 'approved'; result: { decision: string; id: string | null; detail: string }; reviewSaved: boolean }
        | Exclude<Reply, Candidate>
      if (result.status !== 'approved') { setSelected(null); setMessage(result.message); return }
      if (!['study', 'unchanged'].includes(result.result.decision)) {
        setSelected(null); setMessage(result.result.detail || 'The paper could not be added.'); return
      }
      if (research) { research.onAdded(result.result.id); setSelected(null); setMessage('Opening library results…'); return }
      setAdded(result.result.id)
      setCandidates(current => current.filter(item => item.token !== selected.token))
      setSelected(null)
      setMessage(result.reviewSaved ? 'Paper added to your library.' : 'Paper added. The finding could not be cleared; it may still appear in review.')
      router.refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The paper could not be added.') }
    finally { setBusy(false) }
  }

  async function repair() {
    setBusy(true); setMessage('Processing scans…')
    try {
      const response = await fetch(`${base}/api/repair`, { method: 'POST' })
      const payload = await response.json() as { message?: string; receipts?: { decision: string; detail: string }[] }
      if (!response.ok) throw new Error(payload.message || 'Repair failed.')
      setMessage((payload.receipts ?? []).map(item => `${item.decision}: ${item.detail}`).join(' ') || 'No scans are waiting.')
      router.refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Repair failed.') }
    finally { setBusy(false) }
  }

  return <div className={styles.root}>
    {discovery && <section className={styles.panel} aria-label="Selected finding">
      <p className={styles.label}>Selected finding</p><h2>{discovery.title}</h2>
      {discovery.url.startsWith('magnet:') ? <Link href={`/sharing?magnet=${encodeURIComponent(discovery.url)}&discovery=${encodeURIComponent(discovery.key)}&title=${encodeURIComponent(discovery.title)}`}>Review network Markdown in Sharing →</Link> : <>
        <p><a href={discovery.url} target="_blank" rel="noreferrer">Open source ↗</a></p>
        <RemotePaper url={discovery.url} discoveryKey={discovery.key} approvedTitle={discovery.title} onAdded={(id, reviewSaved) => {
          setAdded(id); setMessage(reviewSaved ? 'Paper added to your library.' : 'Paper added. The finding could not be cleared; it may still appear in review.'); router.refresh()
        }} />
      </>}
    </section>}

    <section className={styles.panel} aria-labelledby={chooseId}>
      <h2 id={chooseId}>Choose a PDF</h2>
      <p>Preview the paper first. It is added only when you approve it.</p>
      {desktop ? <button type="button" onClick={() => void choosePdf()} disabled={busy} title="Choose a PDF from your computer"><Icon name="plus" /> Choose PDF</button>
        : <form className={styles.inline} onSubmit={event => { event.preventDefault(); void preview(file) }}>
          <label>PDF path<input className="field" value={file} onChange={event => setFile(event.target.value)} placeholder="/path/to/paper.pdf" /></label>
          <button disabled={busy}>Preview PDF</button>
        </form>}
      {inbox && desktop ? <button type="button" className="secondary" onClick={() => void window.hypothesisDesktop?.openPapers()} title="Open the folder for PDFs waiting to be added"><Icon name="folder" /> Open Papers folder</button> : null}
    </section>

    {selected && <section ref={previewPanel} tabIndex={-1} className={styles.preview} aria-labelledby={previewId}>
      <div className={styles.previewHeader}><div><p className={styles.label}>Ready to review</p><h2 id={previewId}>Preview paper</h2></div><button type="button" className="secondary" onClick={() => setSelected(null)}>Close</button></div>
      <label>Title<input className="field" value={title} onChange={event => setTitle(event.target.value)} maxLength={1000} placeholder="Untitled paper" /></label>
      <label>First author&apos;s family name<input className="field" value={author} onChange={event => setAuthor(event.target.value)} maxLength={100} placeholder="Unknown" /></label>
      <label>Published<input className="field" value={published} onChange={event => setPublished(event.target.value)} maxLength={10} placeholder="YYYY or YYYY-MM-DD" /></label>
      <p className={styles.meta} role="status">{lookup === 'checking' ? 'Looking up the paper’s DOI with Crossref…' : lookup ? `Details from Crossref for DOI ${lookup}.` : 'No matching DOI record was found. Fill in what you know.'}</p>
      <p className={styles.meta}>Saved as {paperName({ title: title || 'Untitled paper', author, published })}</p>
      {(discovery || research) && <p className={styles.meta}>PDF metadata title: {selected.title || 'Not available'}</p>}
      <p className={styles.meta}>{selected.pages} page{selected.pages === 1 ? '' : 's'} · Full PDF screened</p>
      {selected.sparsePages.length > 0 && <p className="banner">{selected.sparsePages.length === 1 ? 'Page' : 'Pages'} {selected.sparsePages.join(', ')} {selected.sparsePages.length === 1 ? 'has' : 'have'} little or no selectable text. The patient data check cannot read images there. Look at {selected.sparsePages.length === 1 ? 'it' : 'them'} in the PDF before adding.</p>}
      <h3>Abstract</h3><p className={styles.abstract}>{selected.abstract || 'No labelled abstract was found in this PDF.'}</p>
      <p className={styles.meta}>Automatic screening can miss sensitive details. Only add published papers that contain no patient records.</p>
      {research && <p>Confirm this PDF matches the selected article before adding its citation details.</p>}
      <button type="button" onClick={() => void approve()} disabled={busy}>Add to library</button>
    </section>}

    {!research && <>
    <TextImport />
    <section className={styles.panel} aria-labelledby="downloads-heading">
      <div className={styles.previewHeader}><div><h2 id="downloads-heading">Downloads to review</h2><p>New PDFs appear here automatically. Choose one to preview it.</p></div><button type="button" className="secondary" onClick={() => void refresh()} disabled={busy} title="Check this folder for PDFs">Refresh</button></div>
      {folder && <p className={styles.meta}>Watching: {folder}</p>}
      {desktop ? <button type="button" className="secondary" onClick={() => void chooseFolder()} disabled={busy}>Choose folder</button>
        : <form className={styles.inline} onSubmit={event => { event.preventDefault(); void saveFolder(folderEdit) }}><label>Downloads folder<input className="field" value={folderEdit} onChange={event => setFolderEdit(event.target.value)} /></label><button disabled={busy}>Use folder</button></form>}
      {candidates.length ? <div className={styles.list}>{candidates.map(candidate => <button type="button" data-private className={styles.row} key={candidate.token} onClick={() => select(candidate)}>
        <span><strong>{candidate.title || 'Untitled PDF'}</strong><small>{candidate.pages} page{candidate.pages === 1 ? '' : 's'}{candidate.modifiedAt ? ` · ${new Date(candidate.modifiedAt).toLocaleDateString()}` : ''}</small></span><span aria-hidden="true">→</span>
      </button>)}</div> : !busy && <p className={styles.meta}>No readable PDFs are waiting in this folder.</p>}
      {unavailable > 0 && <p className={styles.meta}>{unavailable} file{unavailable === 1 ? '' : 's'} could not be previewed. Their details are hidden.</p>}
      {nextOffset !== null && <button type="button" className="secondary" disabled={busy} onClick={() => void refresh(true, nextOffset)}>Load more</button>}
    </section>

    </>}
    {canRepair && <p>Repair sends eligible scans to an external transcription service. Review them first. <button className="secondary" type="button" disabled={busy} onClick={() => void repair()}>Repair scans</button></p>}
    {message && <p role="status" className="banner">{message} {added && <> <Link href={'/references/' + added}>Open paper</Link></>}</p>}
  </div>
}
