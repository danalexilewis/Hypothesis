'use client'

import { PageBar, ViewSwitch } from './page-bar'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

type Schedule = { weekday: string; time: string; timezone: string }
type Feed = {
  id: string
  kind: 'feed'
  url: string
  allow: string[]
  withinDays: number
  titleIncludes: string[]
  enabled: boolean
}
type Pubmed = {
  id: string
  kind: 'pubmed'
  query: string
  retmax: number
  reldate: number
  enabled: boolean
}
type EuropePmc = { id: string; kind: 'europepmc'; query: string; retmax: number; enabled: boolean }
type Search = Feed | Pubmed | EuropePmc
type FeedDraft = Omit<Feed, 'allow' | 'titleIncludes'> & { allowText: string; titleText: string }
type Draft = FeedDraft | Pubmed | EuropePmc
type Item = { id: string; title: string; url: string; publishedAt: string | null }
type Report = {
  id: string
  kind: 'feed' | 'pubmed' | 'europepmc'
  ok: boolean
  error: string | null
  staged: number
  items: Item[]
}
type Latest = { dir: string; startedAt: string; finishedAt: string; searches: Report[] } | null

export function SearchManager({
  initial,
  draftCount,
  latest,
}: {
  draftCount?: number
  initial: { schedule: Schedule; searches: Search[] }
  latest: Latest
}) {
  const router = useRouter()
  const [view, setView] = useState('Searches')
  const editing = view === 'Searches'
  const schedule = initial.schedule
  const [searches, setSearches] = useState<Draft[]>(initial.searches.map(toDraft))
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  function update(index: number, patch: Partial<Draft>) {
    setSearches((current) =>
      current.map((search, item) => {
        if (item !== index) return search
        if (patch.kind && patch.kind !== search.kind) {
          return patch.kind === 'pubmed'
            ? { id: search.id, kind: 'pubmed', query: '', retmax: 25, reldate: 8, enabled: search.enabled }
            : patch.kind === 'europepmc'
              ? { id: search.id, kind: 'europepmc', query: '', retmax: 25, enabled: search.enabled }
              : {
                  id: search.id,
                  kind: 'feed',
                  url: '',
                  allowText: '',
                  titleText: '',
                  withinDays: 8,
                  enabled: search.enabled,
                }
        }
        return { ...search, ...patch } as Draft
      }),
    )
  }

  async function save() {
    setBusy(true)
    setMessage('Saving…')
    try {
      const response = await fetch(`${base}/api/watches`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ schedule, searches: searches.map(fromDraft) }),
      })
      const payload = (await response.json()) as { message?: string }
      if (!response.ok) {
        setMessage(payload.message ?? 'The searches could not be saved.')
        return
      }
      setMessage('Saved. The next run uses this list.')
      if (draftCount) router.replace('/searches')
      router.refresh()
    } catch {
      setMessage('The server stopped responding.')
    } finally {
      setBusy(false)
    }
  }

  async function run() {
    setBusy(true)
    setMessage('Running the saved searches…')
    try {
      const response = await fetch(`${base}/api/watches/run`, { method: 'POST' })
      const payload = (await response.json()) as {
        message?: string
        searches?: { id: string; ok: boolean; staged: number }[]
      }
      if (!response.ok) {
        setMessage(payload.message ?? 'The run failed.')
        return
      }
      const counts = (payload.searches ?? [])
        .map((search) => `${search.id} ${search.ok ? search.staged : 'failed'}`)
        .join(', ')
      setMessage(counts ? `Finished: ${counts}.` : 'Finished with no searches.')
      router.refresh()
    } catch {
      setMessage('The server stopped responding.')
    } finally {
      setBusy(false)
    }
  }

  const when = latest
    ? new Date(latest.startedAt).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: schedule.timezone,
      })
    : ''

  return (
    <>
      <PageBar
        actions={
          editing ? (
            <button className="bar-primary" form="search-form" disabled={busy}>
              Save searches
            </button>
          ) : (
            <button className="bar-primary" type="button" disabled={busy} onClick={() => void run()}>
              Run saved searches
            </button>
          )
        }
      >
        <ViewSwitch label="Saved search views" value={view} onChange={setView} options={['Searches', 'Latest run']} />
      </PageBar>
      <main className="wrap narrow searches">
        <h1>Saved searches</h1>
        {!!draftCount && <p className="banner">Review the first {draftCount === 1 ? 'entry' : draftCount + ' entries'} and choose Save searches to include them in future runs.</p>}
        {message && (
          <p className="banner" role="status">
            {message}
          </p>
        )}
        <form
          id="search-form"
          hidden={!editing}
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <p className="meta">
            Schedule: {schedule.weekday} at {schedule.time} ({schedule.timezone}).{' '}
            <Link href="/settings">Change in Settings</Link>
          </p>
          {!searches.length && <p>Add a PubMed, Europe PMC or feed search to collect new findings for review.</p>}
          {searches.map((search, index) => (
            <fieldset className="search-card" key={`${search.kind}-${index}`}>
              <div className="row">
                <label>
                  Name
                  <input value={search.id} onChange={(event) => update(index, { id: event.target.value })} />
                </label>
                <label>
                  Kind
                  <select
                    value={search.kind}
                    onChange={(event) => update(index, { kind: event.target.value as Search['kind'] })}
                  >
                    <option value="pubmed">PubMed</option>
                    <option value="europepmc">Europe PMC</option>
                    <option value="feed">Feed</option>
                  </select>
                </label>
              </div>
              {search.kind === 'pubmed' || search.kind === 'europepmc' ? (
                <>
                  <label>
                    {search.kind === 'europepmc' ? 'Europe PMC query' : 'PubMed query'}
                    <input value={search.query} onChange={(event) => update(index, { query: event.target.value })} />
                  </label>
                  <div className="row">
                    <label>
                      How many
                      <input
                        inputMode="numeric"
                        value={String(search.retmax)}
                        onChange={(event) => update(index, { retmax: Number(event.target.value) })}
                      />
                    </label>
                    {search.kind === 'pubmed' ? (
                      <label>
                        Days back
                        <input
                          inputMode="numeric"
                          value={String(search.reldate)}
                          onChange={(event) => update(index, { reldate: Number(event.target.value) })}
                        />
                      </label>
                    ) : null}
                  </div>
                </>
              ) : (
                <>
                  <label>
                    Feed URL
                    <input value={search.url} onChange={(event) => update(index, { url: event.target.value })} />
                  </label>
                  <label>
                    Allowed hosts
                    <input
                      value={search.allowText}
                      onChange={(event) => update(index, { allowText: event.target.value })}
                    />
                  </label>
                  <label>
                    Title contains
                    <input
                      value={search.titleText}
                      onChange={(event) => update(index, { titleText: event.target.value })}
                    />
                  </label>
                  <label>
                    Days back
                    <input
                      inputMode="numeric"
                      value={String(search.withinDays)}
                      onChange={(event) => update(index, { withinDays: Number(event.target.value) })}
                    />
                  </label>
                </>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  checked={search.enabled}
                  onChange={(event) => update(index, { enabled: event.target.checked })}
                />
                Enabled
              </label>
              <button
                type="button"
                className="secondary"
                onClick={() => setSearches(searches.filter((_, item) => item !== index))}
              >
                Remove
              </button>
            </fieldset>
          ))}
          <p className="row">
            <button
              type="button"
              className="secondary"
              onClick={() =>
                setSearches([
                  ...searches,
                  { id: '', kind: 'pubmed' as const, query: '', retmax: 25, reldate: 8, enabled: true },
                ])
              }
            >
              Add a search
            </button>
          </p>
        </form>
        <section hidden={editing}>
          <Link className="action" href="/?view=findings">
            Review findings
          </Link>
          <h2>Latest run</h2>
          {!latest ? <p>No run has been staged yet.</p> : null}
          {latest ? (
            <>
              <p className="meta">
                {when} · {latest.dir}
              </p>
              {latest.searches.map((search) => (
                <details key={search.id}>
                  <summary>
                    {provider(search.kind)} · {search.id}: {search.ok ? `${search.staged} staged` : 'failed'}
                  </summary>
                  {!search.ok && search.error ? <p>{search.error}</p> : null}
                  <ul>
                    {search.items.map((item) => (
                      <li key={item.id}>
                        {item.url.startsWith('magnet:') ? (
                          <>
                            <span>{item.title}</span> <code>{item.url}</code>
                          </>
                        ) : (
                          <a href={item.url}>{item.title}</a>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </>
          ) : null}
        </section>
      </main>
    </>
  )
}

function toDraft(search: Search): Draft {
  if (search.kind === 'feed') {
    return { ...search, allowText: search.allow.join(', '), titleText: search.titleIncludes.join(', ') }
  }
  return search
}

function fromDraft(search: Draft): Search {
  if (search.kind === 'feed') {
    const { allowText, titleText, ...rest } = search
    return {
      ...rest,
      allow: allowText
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean),
      titleIncludes: titleText
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    }
  }
  return search
}

function provider(kind: Report['kind']): string {
  return kind === 'europepmc' ? 'Europe PMC' : kind === 'pubmed' ? 'PubMed' : 'Feed'
}
