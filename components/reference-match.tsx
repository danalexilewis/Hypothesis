'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'

export function ReferenceMatch({
  entry,
  sourceSha256,
  choices,
}: {
  entry: string
  sourceSha256: string
  choices?: { id: string; title: string; hash: string }[]
}) {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (choices && !choices.length) return <p className="meta">No other library paper to match yet.</p>
  return (
    <form
      className="row"
      onSubmit={async (event) => {
        event.preventDefault()
        const id = new FormData(event.currentTarget).get('target')
        const target = choices?.find((c) => c.id === id)
        if (choices && !target) return
        setBusy(true)
        setError('')
        try {
          const response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/api/reference-match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry, sourceSha256, target: target?.id ?? '', targetSha256: target?.hash ?? '' }),
          })
          if (!response.ok) throw Error()
          router.refresh()
        } catch {
          setError('Could not update the match. Reload and try again.')
        } finally {
          setBusy(false)
        }
      }}
    >
      {choices && (
        <label>
          Match to a paper in your library
          <select name="target" defaultValue="" required>
            <option value="" disabled>
              Choose a paper
            </option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title} · {c.id}
              </option>
            ))}
          </select>
        </label>
      )}
      <button disabled={busy} className="secondary">
        {choices ? 'Confirm match' : 'Undo match'}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  )
}
