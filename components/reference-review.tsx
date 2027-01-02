'use client'

import { createContext, useContext, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { Review } from '@/src/core/reference-reviews'
import styles from './reference-trails.module.css'

const labels = { unchecked: 'Unchecked', later: 'Later', checked: 'Checked' }
type Action = Review['state'] | 'undo'
type Update = { workId: string; review: Review; title: string }
const Notify = createContext<(update: Update) => void>(() => {})

async function submit(
  question: string,
  workId: string,
  revision: string,
  action: Action,
  sourceSha256?: string,
): Promise<Review> {
  const response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/api/reference-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, workId, revision, action, sourceSha256 }),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.message || 'Could not save this review. Reload and try again.')
  return data.review
}

export function ReviewFilter({
  value,
  links,
  question,
  children,
}: {
  value: string
  links: Record<string, string>
  question: string
  children: ReactNode
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [last, setLast] = useState<Update>()
  const [error, setError] = useState('')
  return (
    <Notify.Provider
      value={(update) => {
        setLast(update)
        setError('')
      }}
    >
      <div className={styles.reviewFilter}>
        <span>Reviewing {question ? <b>“{question}”</b> : <b>the whole library</b>}</span>
        <select
          aria-label="Review status"
          className="select"
          value={value}
          disabled={pending}
          onChange={(event) => {
            const href = links[event.target.value]
            start(() => router.push(href))
          }}
        >
          <option value="all">All reviews</option>
          {Object.entries(labels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {last && value !== 'all' && last.review.state !== value && (
        <div role="status" className={styles.notice}>
          {last.title} · {labels[last.review.state]}
          {last.review.canUndo && (
            <button
              className="action"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  try {
                    await submit(question, last.workId, last.review.revision, 'undo')
                    setLast(undefined)
                    setError('')
                    router.refresh()
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not undo this review.')
                  }
                })
              }
            >
              Undo
            </button>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {children}
    </Notify.Provider>
  )
}

export function ReviewActions({
  question,
  workId,
  sourceSha256,
  review,
  title,
}: {
  question: string
  workId: string
  sourceSha256?: string
  review: Review
  title: string
}) {
  const router = useRouter()
  const notify = useContext(Notify)
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  function act(action: Action) {
    setError('')
    start(async () => {
      try {
        const updated = await submit(question, workId, review.revision, action, sourceSha256)
        notify({ workId, review: updated, title })
        router.refresh()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save this review.')
      }
    })
  }
  return (
    <div>
      <div className={styles.reviewActions} aria-busy={pending}>
        <strong role="status" data-state={review.state}>
          {labels[review.state]}
        </strong>
        {sourceSha256 && review.state !== 'checked' && (
          <button className="action" disabled={pending} onClick={() => act('checked')}>
            Mark as checked
          </button>
        )}
        {review.state === 'unchecked' && (
          <button className="action" disabled={pending} onClick={() => act('later')}>
            Review later
          </button>
        )}
        {review.state !== 'unchecked' && (
          <button className="action" disabled={pending} onClick={() => act('unchecked')}>
            Mark as unchecked
          </button>
        )}
        {review.canUndo && (
          <button className="action" disabled={pending} onClick={() => act('undo')}>
            Undo
          </button>
        )}
      </div>
      {review.changed && (
        <p className="meta">The copy you checked has changed. Review this version before marking it checked.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
