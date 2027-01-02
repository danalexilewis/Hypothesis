'use client'

import { useEffect, useState } from 'react'
import styles from './sharing-workspace.module.css'

type Status = { state: 'on' | 'off' | 'error'; url?: string; login?: string; detail?: string; link?: string }
type Devices = (action: 'status' | 'set' | 'copy' | 'help', enabled?: boolean) => Promise<Status>

export function DeviceAccess() {
  const [devices, setDevices] = useState<Devices>()
  const [status, setStatus] = useState<Status>()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const bridge = (window as unknown as { hypothesisDesktop?: { devices?: Devices } }).hypothesisDesktop?.devices
    if (!bridge) return
    setDevices(() => bridge)
    void bridge('status').then(setStatus)
  }, [])
  async function run(action: 'set' | 'copy' | 'help', enabled?: boolean) {
    if (!devices) return
    setBusy(true)
    setCopied(false)
    try {
      setStatus(await devices(action, enabled))
      setCopied(action === 'copy')
    } catch {
      setStatus({ state: 'error', detail: 'Access could not be changed. Try again.' })
    } finally {
      setBusy(false)
    }
  }
  if (!devices) return null
  const on = status?.state === 'on'
  return (
    <section className={`${styles.panel} ${styles.devices}`} aria-labelledby="devices-title" aria-busy={busy || !status}>
      <div className={styles.devicesTop}>
        <div>
          <h2 id="devices-title">Your other devices</h2>
          <p className={styles.hint}>
            Open this library on your phone or laptop through Tailscale. You can read, write notes, highlight, tick off
            to-dos and save links.
          </p>
        </div>
        <button type="button" role="switch" aria-checked={on} className={on ? styles.secondary : undefined}
          disabled={busy || !status} onClick={() => void run('set', !on)}>
          {busy ? 'Working…' : !status ? 'Checking…' : on ? 'Turn off' : 'Turn on'}
        </button>
      </div>
      {on && (
        <>
          <div className={styles.address}>
            <code>{status.url}</code>
            <button type="button" disabled={busy} onClick={() => void run('copy')}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className={styles.hint}>
            Works on devices signed in to Tailscale as {status.login}. Keep Hypothesis open and this computer awake.
          </p>
        </>
      )}
      {status?.detail && (
        <p role="alert">
          {status.detail}{' '}
          {status.link && <button type="button" className="action" onClick={() => void run('help')}>Open link</button>}
        </p>
      )}
    </section>
  )
}
