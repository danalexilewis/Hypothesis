'use client'

import { PageBar, ViewSwitch } from './page-bar'
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import styles from './sharing-workspace.module.css'
import { DeviceAccess } from './device-access'
import { SharingPeer } from './sharing-peer'
import { TorrentMarkdown } from './torrent-markdown'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Item = { kind: 'paper' | 'note'; id: string; title: string }
type Share = { id: string; kind: Item['kind']; itemId: string; title: string; magnet: string | null; status: 'preparing' | 'starting' | 'active'; peers: number; uploaded: number }

export function SharingWorkspace({ items }: { items: Item[] }) {
  const [view, setView] = useState('Receive')
  const receiving = view === 'Receive'
  const [finding, setFinding] = useState<{ key: string; title: string; url: string } | undefined>()
  useEffect(() => { const params = new URLSearchParams(window.location.search); const url = params.get('magnet'); const key = params.get('discovery'); const title = params.get('title'); if (url && key && title) setFinding({ url, key, title }) }, [])
  const [itemKey, setItemKey] = useState('')
  const [audience, setAudience] = useState<'public' | 'recipient' | ''>('')
  const [shares, setShares] = useState<Share[]>([])
  const [status, setStatus] = useState('Checking active public shares…')
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [message, setMessage] = useState('')
  const selected = items.find((item) => JSON.stringify([item.kind, item.id]) === itemKey)
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`${base}/api/torrents`, { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (!Array.isArray(data.shares)) throw new Error()
      setShares(data.shares); setStatus('')
    } catch { setStatus('Could not check public sharing status.') }
  }, [])
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 5000); return () => clearInterval(timer) }, [refresh])
  async function action(body: object) {
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${base}/api/torrents`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || 'The request failed.')
      await refresh()
      setMessage('action' in body && body.action === 'stop' ? 'Public share stopped.' : 'Public share requested. Check its status below.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The request failed.') }
    finally { setBusy(false) }
  }
  async function start() {
    if (!selected || audience !== 'public' || !confirmed) { setMessage('Choose an item and confirm you want to share it publicly.'); return }
    await action({ action: 'start', kind: selected.kind, id: selected.id, audience: 'public' })
  }
  return <>
    <PageBar actions={<Link href="/handbook/sharing">Sharing guide</Link>}>
      <ViewSwitch label="Sharing views" options={['Receive', 'Send']} value={view} onChange={setView} />
    </PageBar>
    <main className={receiving ? 'wrap narrow' : 'wrap'}>
    <div className={styles.workspace}>
    <h1>Sharing</h1>
    <DeviceAccess />
    {receiving && shares.length > 0 && <p role="status">{shares.length} active public {shares.length === 1 ? 'share' : 'shares'}. <button type="button" className="action" onClick={() => setView('Send')}>Manage shares</button></p>}
    <div hidden={!receiving}>
    <TorrentMarkdown key={finding?.key ?? 'manual'} finding={finding} />
    </div>
    <div hidden={receiving}>
    <div className={styles.layout}>
      <section className={styles.panel} aria-labelledby="share-title">
        <h2 id="share-title">Share an item</h2><p className={styles.hint}>Share only material you have the right to distribute. Sharing sends the selected Markdown paper or note, without original files or figures. Peers can see your IP address.</p>
        <div className={styles.form}>
          <label className={styles.field}>Paper or note
            <select value={itemKey} onChange={(event) => { setItemKey(event.target.value); setConfirmed(false) }}><option value="">Choose an item</option>
              <optgroup label="Papers">{items.filter((item) => item.kind === 'paper').map((item) => <option key={item.id} value={JSON.stringify([item.kind, item.id])}>{item.title}</option>)}</optgroup>
              <optgroup label="Notes">{items.filter((item) => item.kind === 'note').map((item) => <option key={item.id} value={JSON.stringify([item.kind, item.id])}>{item.title}</option>)}</optgroup>
            </select>
          </label>
          {!items.length && <p className={styles.hint}>Add a paper or write a note before sharing.</p>}
          <fieldset className={styles.choices}><legend>Audience</legend>
            <label className={styles.choice}><input type="radio" name="audience" value="public" checked={audience === 'public'} onChange={() => { setAudience('public'); setConfirmed(false) }} /><span><strong>Public</strong><small>Anyone with the magnet link may connect and redistribute it, depending on network reachability.</small></span></label>
            <label className={styles.choice}><input type="radio" name="audience" value="recipient" checked={audience === 'recipient'} onChange={() => { setAudience('recipient'); setConfirmed(false) }} /><span><strong>Specific recipient</strong><small>Send to a selected peer.</small></span></label>
          </fieldset>
          {audience === 'public' && <><p className={styles.hint}>Starting publishes the selected Markdown snapshot to peers. Original files and figures are not included. Peers can see your IP address. Notes include their title and body, not saved quote annotations. Stopping ends this app’s transfer, but cannot recall copies already received.</p><label className={styles.choice}><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>I intend to share {selected ? `“${selected.title}”` : 'the selected item'} publicly and have the right to do so.</span></label><div className={styles.actions}><button type="button" onClick={() => void start()} disabled={busy}>{busy ? 'Working…' : 'Start public share'}</button></div></>}
          {message && <p role="status">{message}</p>}
        </div>
      </section>
      <section className={styles.panel} aria-labelledby="active-title"><h2 id="active-title">Active public shares</h2><p className={styles.hint}>Shares run while this app is open. A peer count shows connections, not confirmed delivery.</p>
        {status && <p role="status">{status}</p>}
        {!shares.length && !status && <p className={styles.hint}>No active public shares.</p>}
        {shares.map((share) => <article className={styles.share} key={share.id}><strong>{share.title || 'Preparing item…'}</strong><p className={styles.notice}>{share.kind === 'paper' ? 'Paper' : 'Note'} · {share.status === 'active' ? 'Active' : share.status === 'starting' ? 'Starting' : 'Preparing'} · {share.peers} connected peers · {share.uploaded.toLocaleString()} bytes uploaded</p>{share.magnet ? <><p className={styles.notice}>Public magnet link</p><code>{share.magnet}</code></> : <p className={styles.notice}>Preparing magnet link…</p>}<div className={styles.actions}><button className={styles.secondary} type="button" disabled={busy} onClick={() => void action({ action: 'stop', id: share.id })}>Stop sharing</button></div></article>)}
      </section>
    </div>
    </div>
    <div hidden={!receiving && audience !== 'recipient'}>
      <SharingPeer item={selected} sending={!receiving && audience === 'recipient'} />
    </div>
    </div>
    </main>
  </>
}
