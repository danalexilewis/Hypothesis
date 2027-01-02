'use client'

import { PageBar, ViewLinks, ImportAction } from './page-bar'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import type { Discovery } from '@/src/core/discoveries'
import { peerSharingEnabled } from '@/src/core/sharing-availability'
import styles from './discovery-review.module.css'
import { RemotePaper } from './remote-paper'
import { SaveLink } from './save-link'
import { SharedSourceDetails } from './shared-source-details'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type ReviewItem = Discovery & { peerId?: string; deferred?: boolean; body?: string; sourceSha256?: string; sourceFormat?: 'pdf' | 'markdown' | 'text' | 'docx'; citation?: { url?: string; source?: string; publishedAt?: string } }
type Undo = { key: string; kind: 'discovery' | 'peer-defer' } | { key: string; kind: 'peer-reject'; entry: ReviewItem }

export function DiscoveryReview({ initial, latest, children, findings, unavailable, finding, sharedHash }: {
  children: ReactNode
  findings: boolean
  finding?: string
  sharedHash?: string
  unavailable: boolean
  initial: Discovery[]; latest: { startedAt: string; searches: { ok: boolean; id: string; error: string | null }[] } | null }) {
  const router = useRouter()
  const [items, setItems] = useState(initial)
  const [shared, setShared] = useState<ReviewItem[]>([])
  const sharedRef = useRef<ReviewItem[]>([])
  const [selected, setSelected] = useState<string | null>(finding ?? null)
  const awaitingShare = useRef(sharedHash)
  useEffect(() => {
    if (!awaitingShare.current) return
    const matches = shared.filter(entry => entry.sourceSha256 === awaitingShare.current)
    if (matches.length !== 1) return
    awaitingShare.current = undefined
    setSelected(matches[0].key)
  }, [shared])
  const [undo, setUndo] = useState<Undo | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const queue: ReviewItem[] = [...shared.filter(entry => !entry.deferred), ...items, ...shared.filter(entry => entry.deferred)]
  const item = queue.find((entry) => entry.key === selected)
  const peer = Boolean(item?.peerId)
  const magnet = item?.url.startsWith('magnet:') ?? false
  const open = (entry: ReviewItem) => { setSelected(entry.key); setTitle(entry.title); setUrl(entry.url); setEditing(false); setMessage('') }
  // An agent can suggest abstracts while this page is open. Ignore a list that
  // was read before the latest review decision.
  const decisions = useRef(0)
  useEffect(() => setItems(initial), [initial])
  useEffect(() => {
    let alive = true
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return
      const before = decisions.current
      try {
        const response = await fetch(`${base}/api/discoveries`, { cache: 'no-store' })
        if (!response.ok) return
        const data = await response.json() as { items: Discovery[] }
        if (alive && before === decisions.current) setItems(data.items)
      } catch { /* Keep the current list. */ }
    }, 10_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])
  const act = useCallback(async (key: string, action: 'reject' | 'defer' | 'undo' | 'edit', metadata?: { title: string; url: string }) => {
    if (busy) return
    decisions.current += 1
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${base}/api/discoveries`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, action, ...metadata }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message)
      decisions.current += 1
      setItems(data.items)
      if (action === 'reject' || action === 'defer') {
        setUndo({ key, kind: 'discovery' })
        setSelected(data.items[0]?.key ?? null)
      } else if (action === 'undo') { setUndo(null); setSelected(key) }
      if (action === 'edit') setEditing(false)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save this review.') }
    finally { setBusy(false) }
  }, [busy])
  useEffect(() => { sharedRef.current = shared }, [shared])
  useEffect(() => {
    if (!peerSharingEnabled || window.location.hostname.endsWith('.ts.net')) return
    let alive = true
    async function poll() {
      try {
        const response = await fetch(`${base}/api/peers`, { cache: 'no-store' })
        if (!response.ok) return
        const status = await response.json() as { incoming?: { id: string; kind: string }[] }
        const incoming = (status.incoming ?? []).filter(entry => entry.kind === 'paper' && /^[a-f0-9]{32}$/.test(entry.id))
        const known = new Set(sharedRef.current.map(entry => entry.peerId))
        const additions = await Promise.all(incoming.filter(entry => !known.has(entry.id)).map(async entry => {
          const result = await fetch(`${base}/api/peers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'preview', id: entry.id }) })
          if (!result.ok) return null
          const paper = await result.json() as { kind?: string; title?: string | null; body?: string; sourceSha256?: string; sourceFormat?: 'pdf' | 'markdown' | 'text' | 'docx'; citation?: { url?: string; source?: string; publishedAt?: string } }
          if (paper.kind !== 'paper' || typeof paper.body !== 'string') return null
          return { id: entry.id, peerId: entry.id, key: `peer:${entry.id}`, title: paper.title || 'Untitled shared paper', url: paper.citation?.url ?? '', abstract: null, body: paper.body, sourceSha256: paper.sourceSha256, sourceFormat: paper.sourceFormat, citation: paper.citation, summary: '', source: paper.citation?.source ?? 'Private share', publishedAt: paper.citation?.publishedAt ?? null, foundAt: new Date().toISOString(), search: 'Private share', kind: 'feed' } as ReviewItem
        }))
        if (!alive) return
        const currentIds = new Set(incoming.map(entry => entry.id))
        setShared(current => [...current.filter(entry => entry.peerId && currentIds.has(entry.peerId)), ...additions.filter((entry): entry is ReviewItem => Boolean(entry) && !current.some(existing => existing.peerId === entry?.peerId))])
      } catch { /* Sharing may be off or unavailable; the rest of the library still works. */ }
    }
    void poll()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void poll() }, 10_000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [])
  const review = useCallback(async (entry: ReviewItem, action: 'defer' | 'reject' | 'add') => {
    // Decisions are made on the computer that holds the library.
    if (document.documentElement.hasAttribute('data-remote')) return
    if (!entry.peerId) {
      if (action === 'add') router.push(entry.url.startsWith('magnet:') ? `/sharing?magnet=${encodeURIComponent(entry.url)}&discovery=${encodeURIComponent(entry.key)}&title=${encodeURIComponent(entry.title)}` : `/import?discovery=${encodeURIComponent(entry.key)}`)
      else await act(entry.key, action)
      return
    }
    if (busy) return
    if (action === 'defer') {
      setShared(current => current.map(candidate => candidate.key === entry.key ? { ...candidate, deferred: true } : candidate))
      setUndo({ key: entry.key, kind: 'peer-defer' })
      setSelected(queue.find(candidate => candidate.key !== entry.key)?.key ?? entry.key)
      return
    }
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${base}/api/peers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: action === 'add' ? 'approve' : 'reject', id: entry.peerId,  }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not update this shared paper.')
      if (action === 'add' && !['added', 'unchanged'].includes(result.result?.decision)) throw new Error('The shared paper could not be added. Try again.')
      setShared(current => current.filter(candidate => candidate.key !== entry.key))
      setSelected(queue.find(candidate => candidate.key !== entry.key)?.key ?? null)
      setUndo(action === 'reject' && typeof result.undoUntil === 'string' ? { key: entry.key, kind: 'peer-reject', entry } : null)
      setMessage(action === 'add' ? 'Shared paper added to your library.' : 'Shared paper rejected. Undo is available briefly.')
      router.refresh()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update this shared paper.') }
    finally { setBusy(false) }
  }, [act, busy, queue, router])
  useEffect(() => {
    if (!findings || !item || editing) return
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('dialog, input, textarea, select, [contenteditable]')) return
      if (event.key === 'ArrowLeft') { event.preventDefault(); void review(item, 'defer') }
      if (event.key === 'ArrowUp') { event.preventDefault(); void review(item, 'reject') }
      if (event.key === 'ArrowRight') { event.preventDefault(); void review(item, 'add') }
      if (event.key === 'Escape') setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [findings, item, editing, review])
  const failures = latest?.searches.filter((search) => !search.ok) ?? []
  const bar = (
    <PageBar actions={findings ? <Link className="desk-only" href="/searches">Manage searches</Link> : <ImportAction />}>
      <ViewLinks label="Library views" links={[
        ['Overview', '/'], [queue.length ? `Findings (${queue.length})` : 'Findings', '/?view=findings'],
      ]} current={findings ? '/?view=findings' : '/'} />
    </PageBar>
  )
  if (!findings) return <>{bar}<main className="wrap">{children}</main></>
  return <>{bar}<main className="wrap narrow">
    <section className={styles.section} aria-labelledby="discoveries-title">
    <h1 id="discoveries-title">New findings</h1>
    {unavailable && <p role="alert">Saved search findings could not be loaded. Reload to try again.</p>}
    <p className={styles.subtle}>{latest ? `Last search ${formatTimestamp(latest.startedAt)}` : 'No scheduled searches have run yet.'} {failures.length ? `${failures.length} search${failures.length === 1 ? '' : 'es'} failed; earlier findings remain available.` : ''}</p>
    {sharedHash && !item && <p role="status">This file is missing. Ask the sender to share the paper or send its DOI. A matching incoming share will appear here for review.</p>}
    <SaveLink onSaved={() => router.refresh()} />
    {failures.length ? <details><summary>Search errors</summary>{failures.map((failure) => <p key={failure.id}>{failure.id}: {failure.error}</p>)}</details> : null}
    {item ? <article className={styles.card} data-dragging={drag ? 'true' : undefined}
      style={drag ? { transform: `translate3d(${drag.x}px, ${drag.y}px, 0) rotate(${Math.max(-7, Math.min(7, drag.x / 22))}deg)` } : undefined}
      onPointerDown={(event) => {
        if (editing || busy || event.button !== 0 || (event.target instanceof Element && event.target.closest('button, a, input, textarea, select'))) return
        pointer.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
      }}
      onPointerMove={(event) => {
        const start = pointer.current
        if (!start || start.id !== event.pointerId) return
        const x = event.clientX - start.x, y = event.clientY - start.y
        if (Math.hypot(x, y) < 12) return
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId)
        setDrag({ x, y }); event.preventDefault()
      }}
      onPointerUp={(event) => {
        const start = pointer.current
        pointer.current = null; setDrag(null)
        if (!start || start.id !== event.pointerId || editing) return
        const dx = event.clientX - start.x, dy = event.clientY - start.y
        if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy)) void review(item, dx < 0 ? 'defer' : 'add')
        else if (dy < -90 && Math.abs(dy) > Math.abs(dx)) void review(item, 'reject')
      }}
      onPointerCancel={() => { pointer.current = null; setDrag(null) }}>
      <div className={styles.cardTop}><span>{peer ? 'Private share' : `${magnet ? 'Torrent feed' : providerName(item.kind)}${item.kind === 'agent' || (item.kind === 'link' && !item.source) ? '' : ` · ${item.source || item.search}`}`}</span><button type="button" className={styles.textButton} onClick={() => setSelected(null)}>Close preview</button></div>
      {editing ? <form onSubmit={(event) => { event.preventDefault(); if (peer) { setShared(current => current.map(entry => entry.key === item.key ? { ...entry, title: title.trim() } : entry)); setEditing(false) } else void act(item.key, 'edit', { title, url }) }} className={styles.edit}>
        <label>Title<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={1000} /></label>{!peer && <label>{magnet ? 'Magnet identifier' : 'Source URL'}<input type={magnet ? 'text' : 'url'} value={url} readOnly={magnet} onChange={(event) => setUrl(event.target.value)} required /></label>}<div><button disabled={busy}>Save metadata</button> <button type="button" onClick={() => setEditing(false)}>Cancel</button></div>
      </form> : <><h2>{item.title}</h2><p className={styles.subtle}>{peer ? 'From a private peer' : item.kind === 'agent' ? `Received ${formatDate(item.foundAt)} · Not checked against the source` : `Published ${item.publishedAt ? formatDate(item.publishedAt) : 'date unavailable'} · ${item.kind === 'link' ? `Saved ${formatDate(item.foundAt)}` : `Found by ${item.search}`}`}</p>
        {peer ? <><p>The sender’s source and fidelity to any original paper are unverified. Review the complete Markdown before adding it.</p><SharedSourceDetails sourceFormat={item.sourceFormat} sourceSha256={item.sourceSha256} citation={item.citation} /><pre className={styles.abstract} style={{ overflowWrap: 'anywhere' }}>{item.body}</pre></> : <><h3>{item.kind === 'agent' ? 'Abstract supplied by the agent' : 'Abstract'}</h3><p className={styles.abstract}>{item.abstract || 'No abstract available from this source.'}</p></>}
        {item.summary ? <p className={styles.citation}>{item.kind === 'feed' ? 'Feed summary' : item.kind === 'agent' ? 'Agent’s details' : 'Citation'}: {item.summary}</p> : null}
        {magnet ? <div className={styles.magnet}><label>Magnet identifier<input aria-label="Magnet identifier" readOnly value={item.url} onFocus={(event) => event.currentTarget.select()} /></label><p className={styles.hint}>Only the info hash is retained. Open Sharing to download and review the Markdown, or copy this identifier.</p><button type="button" onClick={() => { void (async () => { try { if (!navigator.clipboard) throw new Error('Clipboard unavailable'); await navigator.clipboard.writeText(item.url); setMessage('Magnet identifier copied.') } catch { setMessage('Select the identifier to copy it.') } })() }}>Copy identifier</button></div> : !peer && item.url ? <p><a href={item.url} target="_blank" rel="noreferrer">Open source ↗</a></p> : null}
        {item.key === finding && item.kind === 'link' && item.source === 'Europe PMC' &&
          /^https:\/\/(?:pubmed|pmc)\.ncbi\.nlm\.nih\.gov\//.test(item.url) && (
          <RemotePaper key={item.key} linkedFinding discoveryKey={item.key} url={item.url} approvedTitle={item.title}
            onAdded={id => {
              if (id) router.push('/references/' + id.split('/').map(encodeURIComponent).join('/'))
            }} />
        )}
        {!peer && <p className="desk-only"><button type="button" className={styles.textButton} onClick={() => { setTitle(item.title); setUrl(item.url); setEditing(true) }}>Edit metadata</button></p>}
        <div className={`${styles.actions} desk-only`}><button type="button" disabled={busy} onClick={() => void review(item, 'defer')}>← Later</button><button type="button" disabled={busy} onClick={() => void review(item, 'reject')}>↑ Reject</button>{peer ? <button type="button" className={styles.add} disabled={busy} onClick={() => void review(item, 'add')}>Add paper →</button> : <Link id="discovery-add" href={magnet ? `/sharing?magnet=${encodeURIComponent(item.url)}&discovery=${encodeURIComponent(item.key)}&title=${encodeURIComponent(item.title)}` : `/import?discovery=${encodeURIComponent(item.key)}`} className={styles.add}>{magnet ? 'Review in Sharing →' : 'Add paper →'}</Link>}</div>
        <p className={`${styles.hint} desk-only`}>{peer ? 'Add imports the displayed Markdown.' : magnet ? 'Sharing opens the network review. This finding stays here until approved.' : 'Add opens PDF import. This finding stays here until reviewed.'} Use ← later, ↑ reject, or → add.</p></>}
    </article> : queue.length ? <div className={styles.list}>{queue.slice(0, 5).map((entry) => <button type="button" data-private={entry.peerId ? true : undefined} className={styles.row} key={entry.key} onClick={() => open(entry)}><span><strong>{entry.title}</strong><small>{entry.peerId ? 'Private share' : `${entry.url.startsWith('magnet:') ? 'Torrent feed' : providerName(entry.kind)}${entry.kind === 'agent' || (entry.kind === 'link' && !entry.source) ? '' : ` · ${entry.source || entry.search}`}`} · {entry.kind === 'agent' ? formatDate(entry.foundAt) : entry.publishedAt ? formatDate(entry.publishedAt) : 'Date unavailable'}</small></span><span aria-hidden="true">→</span></button>)}<button className={styles.review} type="button" onClick={() => open(queue[0])}>Review {queue.length} finding{queue.length === 1 ? '' : 's'} →</button></div> : !unavailable && <p className={styles.empty}>No findings waiting for review. New results from your scheduled searches, links you save and abstracts suggested by an agent will appear here.</p>}
    {undo ? <button type="button" disabled={busy} className={styles.textButton} onClick={() => {
      if (undo.kind === 'peer-defer') { setShared(current => current.map(entry => entry.key === undo.key ? { ...entry, deferred: false } : entry)); setSelected(undo.key); setUndo(null) }
      else if (undo.kind === 'peer-reject') {
        const previous = undo
        void fetch(`${base}/api/peers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'undo-reject', id: previous.entry.peerId }) }).then(response => {
          if (!response.ok) throw new Error('The undo window has passed.')
          setShared(current => [...current.filter(entry => entry.key !== previous.key), previous.entry]); setSelected(previous.key); setUndo(null); setMessage('Shared paper restored.')
        }).catch(error => { setUndo(null); setMessage(error instanceof Error ? error.message : 'Could not restore the shared paper.') })
      } else void act(undo.key, 'undo')
    }}>Undo last review</button> : null}
    {message ? <p role="status">{message}</p> : null}
  </section></main></>
}

function providerName(kind: Discovery['kind']) {
  return kind === 'link' ? 'Saved link' : kind === 'agent' ? 'Suggested by an agent' : kind === 'europepmc' ? 'Europe PMC' : kind === 'pubmed' ? 'PubMed' : 'Feed'
}

function formatDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatTimestamp(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : `${date.toLocaleString('en-GB', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} UTC`
}
