'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function ImportForms({ inbox, canRepair }: { inbox: boolean; canRepair: boolean }) {
  const router = useRouter()
  const [folder, setFolder] = useState(inbox ? '/papers' : '')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch {
      setMessage('The server stopped responding. Check the receipts before trying again.')
    } finally {
      setBusy(false)
    }
  }

  async function ingest() {
    setMessage('Importing…')
    const response = await fetch(`${base}/api/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: folder }),
    })
    const payload = (await response.json()) as { message?: string; receipts?: { decision: string }[] }
    if (!response.ok) {
      setMessage(payload.message ?? 'Import failed.')
      return
    }
    const totals = new Map<string, number>()
    for (const { decision } of payload.receipts ?? []) totals.set(decision, (totals.get(decision) ?? 0) + 1)
    const counts = [...totals].map(([decision, count]) => count + ' ' + decision).join(', ')
    setMessage(counts ? `Finished: ${counts}.` : 'Nothing to import.')
    router.refresh()
  }

  async function repair() {
    setMessage('Repair runs only on scans, and only when a key is set.')
    const response = await fetch(`${base}/api/repair`, { method: 'POST' })
    const payload = (await response.json()) as { message?: string; receipts?: { decision: string; detail: string }[] }
    if (!response.ok) {
      setMessage(payload.message ?? 'Repair failed.')
      return
    }
    const lines = (payload.receipts ?? []).map((receipt) => `${receipt.decision}: ${receipt.detail}`)
    setMessage(lines.length ? lines.join(' ') : 'No scans are waiting.')
    router.refresh()
  }

  return (
    <div>
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault()
          void run(ingest)
        }}
      >
        {!inbox && (
          <input
            className="field"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            placeholder="examples/pdfs"
            aria-label="Folder or PDF path"
          />
        )}
        <button type="submit" disabled={busy || !folder.trim()}>{inbox ? 'Import Papers folder' : 'Import'}</button>
      </form>
      {canRepair && (
        <p>
          <button type="button" disabled={busy} onClick={() => void run(repair)}>
            Repair scans
          </button>
        </p>
      )}
      {message ? <p role="status" className="hypothesis-meta">{message}</p> : null}
    </div>
  )
}
