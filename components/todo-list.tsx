'use client'
import { PageBar, ViewSwitch } from './page-bar'
import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { TaskField } from './mention-field'
import { Icon } from './icon'
import type { Target } from '@/src/core/links'

export function TaskPage({
  composer,
  open,
  completed,
}: {
  composer: ReactNode
  open: ReactNode
  completed: ReactNode
}) {
  const [filter, setFilter] = useState('All')
  return (
    <>
      <PageBar
        actions={
          filter !== 'Completed' && (
            <button type="submit" form="task-form" className="bar-primary">
              <Icon name="plus" />
              Add to-do
            </button>
          )
        }
      >
        <ViewSwitch label="To-do views" options={['All', 'Open', 'Completed']} value={filter} onChange={setFilter} />
      </PageBar>
      <main className="wrap narrow todos">
        <h1>To-dos</h1>
        <div hidden={filter === 'Completed'}>
          {composer}
          {open}
        </div>
        {filter !== 'Open' && (completed || (filter === 'Completed' && <p>No completed to-dos.</p>))}
      </main>
    </>
  )
}

export function TaskControl({
  id,
  done,
  children,
  initial,
  targets,
  linked,
}: {
  id?: string
  done?: boolean
  children?: ReactNode
  initial?: string
  targets?: Target[]
  linked?: Target
}) {
  const router = useRouter()
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  async function send(payload: object) {
    if (busy) return
    setError(false)
    setBusy(true)
    try {
      const response = await fetch((process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis') + '/api/todos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!response.ok) throw new Error()
      if (!id) {
        setVersion((v) => v + 1)
        // Replacing and refreshing at the same time can render an older task list
        // after the next interaction. A query-linked draft only needs one navigation.
        if (window.location.search) router.replace('/todos')
        else router.refresh()
      } else {
        router.refresh()
      }
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const alert = error && <p role="alert">Could not save this to-do. Check the text and try again.</p>
  return id ? (
    <li className="task" id={'task-' + id}>
      <input
        type="checkbox"
        checked={done}
        disabled={busy}
        aria-label={done ? 'Reopen to-do' : 'Complete to-do'}
        onChange={(e) => void send({ id, done: e.target.checked })}
      />
      <div>
        {children}
        {alert}
      </div>
    </li>
  ) : (
    <form
      id="task-form"
      aria-busy={busy}
      className="entry-form task-entry"
      onSubmit={(e) => {
        e.preventDefault()
        const body = String(new FormData(e.currentTarget).get('body')).trim()
        if (body) void send({ body })
        else setError(true)
      }}
    >
      <TaskField
        linked={version ? undefined : linked}
        key={version}
        targets={targets ?? []}
        initial={version ? '' : initial}
      />
      {busy && <p role="status">Saving to-do…</p>}
      {alert}
    </form>
  )
}
