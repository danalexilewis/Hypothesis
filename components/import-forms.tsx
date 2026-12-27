'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/lewis'

export function ImportForms() {
  const router = useRouter()
  const [folder, setFolder] = useState('')
  const [message, setMessage] = useState('')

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
    const counts = (payload.receipts ?? []).map((receipt) => receipt.decision).join(', ')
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
          void ingest()
        }}
      >
        <input
          className="field"
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
          placeholder="/home/david/papers"
          aria-label="Folder or PDF path"
        />
        <button type="submit">Import</button>
      </form>
      <p>
        <button type="button" onClick={() => void repair()}>
          Repair scans
        </button>
      </p>
      {message ? <p className="lewis-meta">{message}</p> : null}
    </div>
  )
}
