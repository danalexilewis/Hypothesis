'use client'

import { useState, type ReactNode } from 'react'
import type { Note } from '@/src/core/notes'
import { ViewSwitch } from './page-bar'
import { post } from './local-api'

export function SaveMarkdownCopy({ note, edit }: { note?: Note; edit: boolean }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const form = document.getElementById('note-form')
      const data = edit && form instanceof HTMLFormElement ? new FormData(form) : undefined
      if (edit && (!data?.has('body') || data.has('attaching'))) throw new Error('Wait for the editor to finish, then try again.')
      const title = data ? String(data.get('title') ?? '').trim() : note?.title
      const body = data ? String(data.get('body') ?? '') : note?.body
      const citations = data ? data.has('citations') ? JSON.parse(String(data.get('citations'))) : undefined : note?.citations
      if (!title || !body?.trim()) throw new Error('Enter the draft title and some text before saving a copy.')
      const { markdown } = await post<{ markdown: string }>('markdown-copy', { title, body, citations })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
      link.download = (title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(0, 100).trim() || 'Draft') + '.md'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 30_000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare a Markdown copy. Your draft is still here.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="copy-action">
      <button type="button" className="action" disabled={busy} onClick={save}>{busy ? 'Preparing copy…' : 'Save Markdown copy'}</button>
      <p>Includes the draft and references. Private annotations, saved quotes and notebook links stay here.</p>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export function DraftViews({ review, children, showSource }: { review: ReactNode; children: ReactNode; showSource: boolean }) {
  const [view, setView] = useState(showSource ? 'Original Markdown' : 'Review draft')
  const [opened, setOpened] = useState(showSource)
  return (
    <>
      <ViewSwitch label="Draft view" options={['Review draft', 'Original Markdown']} value={view} onChange={next => {
        if (next === 'Original Markdown') setOpened(true)
        setView(next)
      }} />
      {view === 'Review draft' && review}
      {opened && <div hidden={view !== 'Original Markdown'}>{children}</div>}
    </>
  )
}
