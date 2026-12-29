'use client'

import { useEffect, useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
export function DownloadSettings({ initial }: { initial: string }) {
  const [desktop, setDesktop] = useState(false)
  useEffect(() => setDesktop(Boolean(window.hypothesisDesktop?.chooseFolder)), [])
  const [folder, setFolder] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [message, setMessage] = useState('')

  async function save(value: string) {
    if (!value) return
    try {
      const response = await fetch(`${base}/api/pdf-preview`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'set-folder', path: value }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message)
      setFolder(value)
      setDraft(value)
      setMessage('Downloads folder saved.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not use this folder.')
    }
  }
  async function choose() {
    const selected = await window.hypothesisDesktop?.chooseFolder().catch(() => null)
    if (selected) await save(selected)
  }
  return (
    <section aria-labelledby="downloads-settings">
      <h2 id="downloads-settings">Downloads folder</h2>
      <p>Hypothesis looks here for PDFs you can preview and choose to add. Files are never imported automatically.</p>
      <p className="meta">Current folder: {folder}</p>
      {desktop && (
        <button type="button" className="secondary" onClick={choose}>
          Choose folder
        </button>
      )}
      <details open={!desktop}>
        <summary>Enter a folder path</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save(draft)
          }}
        >
          <label>
            Folder path
            <input className="field" value={draft} onChange={(event) => setDraft(event.target.value)} />
          </label>
          <button type="submit">Save folder</button>
        </form>
      </details>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
