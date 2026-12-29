'use client'

import { useCallback, useEffect, useState } from 'react'
import styles from './sharing-workspace.module.css'
import { SharedSourceDetails } from './shared-source-details'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
type Item = { kind: 'paper' | 'note'; id: string; title: string }
type Incoming = { id: string; kind: 'paper' | 'note' }
type PeerStatus = { active: boolean; certificate?: string; fingerprint?: string; address?: { host: string; port: number } | null; incoming?: Incoming[] }

/** Certificate exchange is deliberate; no contacts or identities are discovered automatically. */
export function SharingPeer({ item, sending }: { item?: Item; sending: boolean }) {
  const [state, setState] = useState<PeerStatus | null>(null)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [recipientHost, setRecipientHost] = useState('')
  const [recipientPort, setRecipientPort] = useState('')
  const [certificate, setCertificate] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [preview, setPreview] = useState<{ id: string; data: Record<string, unknown> } | null>(null)
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`${base}/api/peers`, { cache: 'no-store' })
      if (!response.ok) throw new Error()
      setState(await response.json())
    } catch { setMessage('Could not check the peer service.') }
  }, [])
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 5000); return () => clearInterval(timer) }, [refresh])
  async function action(body: object): Promise<Record<string, unknown> | null> {
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${base}/api/peers`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'The peer request failed.')
      await refresh()
      return result
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The peer request failed.'); return null }
    finally { setBusy(false) }
  }
  async function start() {
    if (!host.trim() || !port || !certificate.trim()) { setMessage('Enter a listening address, port and the peer certificate.'); return }
    const result = await action({ action: 'start', host: host.trim(), port: Number(port), allowedCertificates: [certificate.trim()] })
    if (result) setMessage('Peer listener started. Only the configured certificate is allowed.')
  }
  async function send() {
    if (!item || !recipientHost.trim() || !recipientPort || !certificate.trim()) { setMessage('Choose an item and enter the recipient address, port and certificate.'); return }
    const result = await action({ action: 'send', host: recipientHost.trim(), port: Number(recipientPort), recipientCertificate: certificate.trim(), kind: item.kind, id: item.id })
    if (result?.status === 'sent') setMessage('The recipient received the item and can review it before adding it.'); else if (result) setMessage('The transfer was not confirmed.')
  }
  return <section className={`${styles.panel} ${styles.peer}`} aria-labelledby="peer-title">
    <h2 id="peer-title">Specific recipients</h2>
    <p className={styles.hint}>Share the selected Markdown paper or note; original files and figures are not included. Peers can see your IP address. Exchange public certificates and connection addresses outside Hypothesis. Peers need reachable addresses because the app does not set up network traversal. Verify the certificate with your recipient through a trusted channel. Stopping discards unreviewed incoming items and deletes this identity. Create and exchange a new identity before reconnecting.</p>
    <div className={styles.actions}>
      {state && !state.certificate && <button type="button" disabled={busy} onClick={() => void action({ action: 'identity' })}>Create identity</button>}
      {state?.certificate && <button className={styles.secondary} type="button" disabled={busy} onClick={async () => { const result = await action({ action: 'stop' }); if (result) { setPreview(null); setCertificate(''); setMessage('Peer service stopped. Exchange certificates again before reconnecting.'); } }}>Stop peer service</button>}
    </div>
    {state?.certificate && <>
      <div className={styles.status}><strong>Your public certificate</strong><p className={styles.hint}>Fingerprint: {state.fingerprint || 'Unavailable'}</p><pre>{state.certificate}</pre></div>
      <div className={styles.form}>
        <label className={styles.field}>Recipient public certificate<textarea value={certificate} onChange={(event) => setCertificate(event.target.value)} placeholder="Paste the verified certificate" /></label>
        {!state.active && <><p className={styles.hint}>To receive, choose an address and port on this computer and allow this recipient’s certificate.</p><div className={styles.peerGrid}><label className={styles.field}>Listen address<input value={host} onChange={(event) => setHost(event.target.value)} placeholder="Address on this computer" /></label><label className={styles.field}>Listen port<input type="number" min="1" max="65535" value={port} onChange={(event) => setPort(event.target.value)} /></label></div><div><button type="button" disabled={busy} onClick={() => void start()}>Start listening</button></div></>}
        {state.active && <p className={styles.hint}>Listening{state.address ? ` at ${state.address.host}:${state.address.port}` : ''}. Stop the service to change the allowed certificate.</p>}
        {sending && !state.active && <p className={styles.hint}>Start listening before sending to this recipient.</p>}
        {sending && state.active && <><p className={styles.hint}>{item ? `Send ${item.kind}: ${item.title}` : 'Choose an item above before sending.'} This transfers only the selected Markdown, without original files or figures. The recipient can see your IP address. For a note, the title and body are sent; saved quote annotations are not included.</p><div className={styles.peerGrid}><label className={styles.field}>Recipient address<input value={recipientHost} onChange={(event) => setRecipientHost(event.target.value)} /></label><label className={styles.field}>Recipient port<input type="number" min="1" max="65535" value={recipientPort} onChange={(event) => setRecipientPort(event.target.value)} /></label></div><div><button type="button" disabled={busy} onClick={() => void send()}>Send selected item</button></div></>}
      </div>
    </>}
    {message && <p role="status">{message}</p>}
    <div className={styles.incoming}><h3>Incoming items</h3><p className={styles.hint}>Incoming items remain outside the library until you review and approve them.</p>
      {state && !state.incoming?.length && <p className={styles.hint}>No incoming items to review.</p>}
      {state?.incoming?.map((entry) => <article key={entry.id}><strong>Incoming {entry.kind}</strong><div className={styles.actions}><button className={styles.secondary} type="button" disabled={busy} onClick={async () => { const result = await action({ action: 'preview', id: entry.id }); if (result && result.kind === entry.kind && typeof result.body === 'string' && typeof result.title === 'string') setPreview({ id: entry.id, data: result }); else if (result) setMessage('Could not preview the incoming Markdown.') }}>Preview item</button><button className={styles.secondary} type="button" disabled={busy} onClick={async () => { if (await action({ action: 'reject', id: entry.id })) { if (preview?.id === entry.id) setPreview(null); setMessage('Incoming item discarded.') } }}>Discard</button></div>
        {preview?.id === entry.id && <div className={styles.status}><h4>Review incoming {entry.kind}</h4><p><strong>{typeof preview.data.title === 'string' ? preview.data.title : 'Untitled note'}</strong></p><p className={styles.hint}>The sender’s source and fidelity to any original paper are unverified. Automatic screening can miss sensitive details.</p><SharedSourceDetails sourceFormat={preview.data.sourceFormat} sourceSha256={preview.data.sourceSha256} citation={preview.data.citation} /><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{typeof preview.data.body === 'string' ? preview.data.body : ''}</pre><button type="button" disabled={busy} onClick={async () => { const result = await action({ action: 'approve', id: entry.id }); if (result?.status === 'approved') { setPreview(null); setMessage(result.result && typeof result.result === 'object' && 'indexUpdated' in result.result && result.result.indexUpdated === false ? 'Item added to your library, but search needs attention.' : 'Item added to your library.'); } else if (result) setMessage('The item could not be added.') }}>Approve and add</button></div>}
      </article>)}
    </div>
  </section>
}
