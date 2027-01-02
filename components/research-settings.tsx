'use client'

import { useEffect, useState } from 'react'
import { UniversityLibrarySettings } from './university-library'
import type { Provider, ResearchStatus } from './desktop-research'

const sources = {
  unpaywall: { name: 'Unpaywall', label: 'Contact email' },
  openalex: { name: 'OpenAlex', label: 'Personal API key' },
}

export function ResearchSettings() {
  const [status, setStatus] = useState<ResearchStatus>()
  const [desktop, setDesktop] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<Provider>()
  const [message, setMessage] = useState('')

  async function update(action: 'status' | 'save' | 'forget', source?: Provider, value?: string) {
    const bridge = window.hypothesisResearch
    if (!bridge) return
    setBusy(true)
    setMessage('')
    try {
      const result = await bridge.settings(action, source, value)
      setStatus(result.status)
      if (result.error) setMessage(result.error)
      else if (source) {
        setEditing(undefined)
        setMessage(sources[source].name + (action === 'save' ? ' saved on this device.' : ' disconnected.'))
      }
    } catch {
      setMessage('Could not access research settings. Try again.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    setDesktop(Boolean(window.hypothesisResearch))
    void update('status')
  }, [])

  const recover = !status?.canSave || status.openalex === 'locked' || status.unpaywall === 'locked'
  return (
    <>
      <h2>Research sources</h2>
      <p>
        Find open copies by DOI. PubMed, Europe PMC and CORE are available without an account. Find DOI uses public
        Crossref search without a key or saved email.
      </p>
      {desktop === false && <p>Open the desktop app to connect Unpaywall or OpenAlex.</p>}
      {desktop && (
        <>
          <p>
            Test and save sends the public DOI 10.7717/peerj.4375 to the selected source. This lookup may count toward
            your allowance. Connections are encrypted for this computer’s user profile and apply across libraries.
          </p>
          {recover && !busy && (
            <>
              {status && (
                <p className="banner">
                  Enable or unlock your system keychain, then try again. Disconnecting deletes the local record.
                </p>
              )}
              <button className="secondary" onClick={() => void update('status')}>
                Check secure storage
              </button>
            </>
          )}
          <p role="status">{busy ? 'Checking connection…' : message}</p>
          {status &&
            (['unpaywall', 'openalex'] as const).map((source) => {
              const { name, label } = sources[source]
              const state = status[source]
              return (
                <section key={source} aria-labelledby={source}>
                  <h3 id={source}>{name}</h3>
                  {source === 'unpaywall' ? (
                    <p>
                      <a href="https://unpaywall.org/products/api" target="_blank" rel="noreferrer">
                        Unpaywall
                      </a>{' '}
                      receives your contact email with each lookup. No account required.
                    </p>
                  ) : (
                    <p>
                      Create or revoke a key in{' '}
                      <a href="https://openalex.org/settings/api" target="_blank" rel="noreferrer">
                        OpenAlex settings
                      </a>
                      . This optional key also signs you in. Requests can use your prepaid credits. Disconnecting only
                      removes the key here.
                    </p>
                  )}
                  {state !== 'missing' && <p className="meta">{state === 'locked' ? 'Locked' : 'Saved'} · ••••••••</p>}
                  {status.canSave && (state === 'missing' || (state === 'ready' && editing === source)) ? (
                    <form
                      autoComplete="off"
                      onSubmit={(event) => {
                        event.preventDefault()
                        const field = event.currentTarget.querySelector('input')!
                        void update('save', source, field.value)
                        field.value = ''
                      }}
                    >
                      <label>
                        {label}
                        <input
                          className="field"
                          type={source === 'openalex' ? 'password' : 'email'}
                          autoComplete="off"
                          spellCheck={false}
                          autoCapitalize="none"
                          required
                          maxLength={512}
                          disabled={busy}
                        />
                      </label>
                      <p className="row">
                        <button disabled={busy}>Test and save</button>
                        {state === 'ready' && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() => setEditing(undefined)}
                          >
                            Cancel
                          </button>
                        )}
                      </p>
                    </form>
                  ) : (
                    state !== 'missing' && (
                      <div className="row">
                        {state === 'ready' && status.canSave && (
                          <button className="secondary" disabled={busy} onClick={() => setEditing(source)}>
                            Replace
                          </button>
                        )}
                        <button className="action" disabled={busy} onClick={() => void update('forget', source)}>
                          Disconnect
                        </button>
                      </div>
                    )
                  )}
                </section>
              )
            })}
        </>
      )}
      <UniversityLibrarySettings />
    </>
  )
}
