'use client'

import { useEffect, useState } from 'react'
import { libraryUrl } from '../tools/desktop/research/library-url.cjs'
import type {} from './desktop-research'

const storageKey = 'hypothesis.university-library'

async function libraryLink(action: 'read' | 'save' | 'forget', value?: string) {
  const desktop = window.hypothesisResearch
  if (desktop) return libraryUrl(await desktop.libraryLink(action, value))
  if (action === 'forget') localStorage.removeItem(storageKey)
  if (action === 'save' && value) localStorage.setItem(storageKey, value)
  return libraryUrl(localStorage.getItem(storageKey))
}

function useLibraryLink() {
  const [url, setUrl] = useState<string | null>()
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    function refresh() {
      void libraryLink('read').then(
        (value) => {
          if (active) setUrl(value)
        },
        () => {
          if (active) {
            setUrl(null)
            setMessage('Could not read your library link.')
          }
        },
      )
    }
    refresh()
    window.addEventListener('storage', refresh)
    return () => {
      active = false
      window.removeEventListener('storage', refresh)
    }
  }, [])
  return { url, setUrl, message, setMessage }
}

function Portal({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
      Open university library
    </a>
  )
}

export function UniversityLibraryLink({ identifier }: { identifier: string }) {
  const { url } = useLibraryLink()
  return url ? (
    <div>
      <p>
        <Portal url={url} /> · {new URL(url).hostname}
      </p>
      <p className="meta">
        Search for <strong style={{ userSelect: 'all' }}>{identifier}</strong> in your browser. Return here with the
        PDF. Your sign-in stays in the browser.
      </p>
    </div>
  ) : null
}

export function UniversityLibrarySettings() {
  const { url, setUrl, message, setMessage } = useLibraryLink()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  async function change(input: string | null) {
    const value = libraryUrl(input)
    if (input !== null && !value) {
      setMessage(
        'Use a public HTTPS homepage with a simple path. Leave out sign-in details, numbers in the path, queries and fragments.',
      )
      return
    }
    setBusy(true)
    try {
      setUrl(value ? await libraryLink('save', value) : await libraryLink('forget'))
      setEditing(false)
      setMessage(value ? 'Library link saved.' : 'Library link removed.')
    } catch {
      setMessage('Could not update your library link. Check local storage and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="university-library">
      <h3 id="university-library">University library</h3>
      <p>
        Save an optional link to your library’s public homepage in this profile. Open it from Find article to sign in or
        request a copy yourself. Hypothesis sends no citation details.
      </p>
      {url !== undefined &&
        (url && !editing ? (
          <>
            <p className="meta">{url}</p>
            <div className="row">
              <Portal url={url} />
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setEditing(true)
                  setMessage('')
                }}
              >
                Edit library link
              </button>
              <button className="action" disabled={busy} onClick={() => void change(null)}>
                Remove library link
              </button>
            </div>
          </>
        ) : (
          <form
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault()
              void change(event.currentTarget.querySelector('input')!.value)
            }}
          >
            <label>
              Library website
              <input
                className="field"
                type="url"
                required
                defaultValue={url ?? ''}
                maxLength={512}
                placeholder="https://library.example.edu/"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                disabled={busy}
              />
            </label>
            <p className="row">
              <button disabled={busy}>Save library link</button>
              {url && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setEditing(false)
                    setMessage('')
                  }}
                >
                  Cancel
                </button>
              )}
            </p>
          </form>
        ))}
      <p role="status">{message}</p>
    </section>
  )
}
