'use client'

import { useState, type ReactNode } from 'react'
import { articleAddress } from '@/src/core/article-address'
import { post } from './local-api'

export function LibrarySearchForm({ children }: { children: ReactNode }) {
  const [link, setLink] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      <form
        className="find"
        role="search"
        aria-busy={busy}
        onInput={(event) => {
          setError('')
          setLink(!!articleAddress(String(new FormData(event.currentTarget).get('q'))))
        }}
        onSubmit={async (event) => {
          const url = articleAddress(String(new FormData(event.currentTarget).get('q')))
          if (!url && !busy) return
          event.preventDefault()
          if (!url || busy) return
          setBusy(true)
          setError('')
          try {
            const { href } = await post<{ href: string }>('links', { url })
            window.location.assign((process.env.NEXT_PUBLIC_BASE_PATH ?? '') + href)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not open this article.')
            setBusy(false)
          }
        }}
      >
        {children}
      </form>
      {error ? (
        <p data-article-status role="alert">
          {error}
        </p>
      ) : (
        (busy || link) && (
          <p data-article-status className="meta" role="status">
            {busy
              ? 'Looking for this article…'
              : 'Search opens your copy first. Missing articles are checked with Europe PMC or Crossref and saved in Findings for review.'}
          </p>
        )
      )}
    </>
  )
}
