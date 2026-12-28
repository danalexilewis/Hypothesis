'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Icon } from './icon'

declare global {
  interface Window {
    hypothesisDesktop?: { openPapers: () => Promise<boolean> }
  }
}

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

export function ImportForms({ inbox, canRepair }: { inbox: boolean; canRepair: boolean }) {
  const router = useRouter()
  const [desktop, setDesktop] = useState(false)
  const [folderError, setFolderError] = useState(false)
  useEffect(() => setDesktop(Boolean(window.hypothesisDesktop)), [])
  const [folder, setFolder] = useState(inbox ? '/papers' : '')
  const [message, setMessage] = useState('')
  const [finished, setFinished] = useState(false)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setFinished(false)
    try {
      await action()
    } catch {
      setMessage('The server stopped responding. Check the receipts before trying again.')
    } finally {
      setBusy(false)
    }
  }

  async function ingest() {
    if (!folder.trim()) {
      setMessage('Enter the path to a PDF or folder.')
      return
    }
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
    const names: Record<string, string> = {
      study: 'added',
      scan: 'held for review',
      refused: 'refused',
      unchanged: 'already in library',
      error: 'failed',
    }
    const counts = [...totals].map(([decision, count]) => count + ' ' + names[decision]).join(' · ')
    setFinished(totals.has('study') || totals.has('unchanged'))
    setMessage(counts ? `Import complete. ${counts}.` : 'Nothing to import.')
    router.refresh()
  }

  async function repair() {
    setMessage('Processing scans…')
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
        className="import-form"
        onSubmit={(event) => {
          event.preventDefault()
          void run(ingest)
        }}
      >
        {inbox ? (
          <div className="folder-step">
            <h2>1. Add PDFs to the Papers folder</h2>
            <p>Copy published papers into this folder. Leave them there so links to the originals keep working.</p>
            {desktop && (
              <button
                type="button"
                className="secondary"
                onClick={async () => {
                  const opened = await window.hypothesisDesktop?.openPapers().catch(() => false)
                  setFolderError(!opened)
                }}
              >
                <Icon name="folder" /> Open Papers folder
              </button>
            )}
            {(!desktop || folderError) && (
              <p role="status">In the desktop menu, choose Library → Open Papers Folder.</p>
            )}
          </div>
        ) : (
          <label>
            Folder or PDF path (required)
            <input
              required
              className="field"
              value={folder}
              onChange={(event) => setFolder(event.target.value)}
              placeholder="examples/pdfs"
              aria-label="Folder or PDF path"
            />
          </label>
        )}
        <div className="folder-step">
          {inbox && <h2>2. Import the folder</h2>}
          <p>
            Check every file first. Never include patient records, letters or private files. Automatic checks can miss
            sensitive details.
          </p>
          <button type="submit" disabled={busy}>
            <Icon name="plus" /> {busy ? 'Working…' : inbox ? 'Import Papers folder' : 'Import PDFs'}
          </button>
        </div>
      </form>
      {canRepair && (
        <p>
          Repair sends pages of eligible scans to an external transcription service. Review the scans first.{' '}
          <button className="secondary" type="button" disabled={busy} onClick={() => void run(repair)}>
            Repair scans
          </button>
        </p>
      )}
      {message ? (
        <p role="status" className="banner">
          {message} {!busy && finished && <Link href="/">View library</Link>}
        </p>
      ) : null}
    </div>
  )
}
