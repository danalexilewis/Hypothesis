'use client'
import { PageBar, BackLink, ViewSwitch } from './page-bar'
import Link from 'next/link'
import { useState, useEffect, type ReactNode } from 'react'
import { todoUrl } from '@/src/core/links'
import { Icon, Book } from './icon'
import { resultSnippet, resultUrl } from './passages'

type Paper = { id: string; title: string; updatedAt: string; method: string }
type Hit = { title: string; snippet: string; collection: string; href: string; page: number | null }

function PaperIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 50 66" className="thumb" fill="none">
      <rect width="50" height="66" fill="white" />
      <path d="M0 2h50M5 9h38M5 13h25" stroke="currentColor" strokeWidth="2.5" />
      <path d="M5 18h17M5 23h40M5 26h40M5 29h32" stroke="#9ca79d" />
      {Array.from({ length: 9 }, (_, i) => (
        <path key={i} d={'M5 ' + (35 + i * 3) + 'h18m4 0h17'} stroke="#c1c8bf" />
      ))}
    </svg>
  )
}

export function Papers({ papers }: { papers: Paper[] }) {
  const [resume, setResume] = useState<{ id: string; page: number; total: number; updatedAt: string }>()
  useEffect(() => {
    try {
      const entry = JSON.parse(localStorage.getItem('hypothesis.reading') || 'null')
      if (entry?.page > 0 && entry.page <= entry.total) setResume(entry)
    } catch {
      /* Storage is optional. */
    }
  }, [])
  const current = papers.find((p) => p.id === resume?.id && p.updatedAt === resume?.updatedAt)
  const sorted = [...papers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)
  return (
    <div className="columns">
      <section>
        <div className="between sectionhead">
          <h2>Recently added</h2>
          <Link href="/references" className="action">
            All sources <Icon name="right" />
          </Link>
        </div>
        {sorted.map((p) => (
          <Link className="paper-row" key={p.id} href={'/references/' + p.id}>
            <PaperIcon />
            <span>
              <strong>{p.title}</strong>
              <small>
                {p.method === 'transcription'
                  ? 'Transcription'
                  : p.method === 'local-text'
                    ? 'Text source'
                    : p.method === 'shared-text' || p.method === 'shared-markdown'
                      ? 'Shared Markdown'
                      : 'PDF'}{' '}
                · Added{' '}
                {new Date(p.updatedAt).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
              </small>
            </span>
            <Icon name="next" />
          </Link>
        ))}
      </section>
      <aside>
        <h2 className="sectionhead">{current ? 'Continue reading' : 'Notebook'}</h2>
        {current && resume ? (
          <Link className="resume" href={'/references/' + current.id + '#page-' + resume.page}>
            <div className="plate">
              <Book />
              <span aria-hidden="true">{resume.page}</span>
            </div>
            <strong>{current.title}</strong>
            <progress value={resume.page} max={resume.total} aria-label="Reading progress" />
            <span className="between">
              {current.method === 'local-text' || current.method === 'shared-text'
                ? 'Continue reading'
                : `Resume on page ${resume.page} of ${resume.total}`}{' '}
              <Icon name="right" />
            </span>
          </Link>
        ) : (
          <div className="margin-note">
            <p>Select a passage in a paper to save it in your notebook.</p>
            <Link href="/notes" className="action">
              Open notebook <Icon name="right" />
            </Link>
          </div>
        )}
      </aside>
    </div>
  )
}

const labels: Record<string, string> = {
  references: 'Papers',
  notes: 'Notes',
  projects: 'Projects',
  handbook: 'Help',
}
function Highlight({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  return i < 0 ? (
    text
  ) : (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

export function Results({
  hits,
  query,
  children,
  failed,
}: {
  hits: Hit[]
  query: string
  children: ReactNode
  failed?: boolean
}) {
  const [filter, setFilter] = useState('')
  const shown = (key: string) => hits.filter((h) => !key || h.collection === key)
  const keys = ['', ...Object.keys(labels).filter((key) => shown(key).length)]
  const active = keys.includes(filter) ? filter : ''
  const options = keys.map((key) => `${labels[key] ?? 'All'} (${shown(key).length})`)
  return (
    <>
      <PageBar>
        {keys.length > 2 ? (
          <ViewSwitch
            label="Filter results"
            options={options}
            value={options[keys.indexOf(active)]}
            onChange={(option) => setFilter(keys[options.indexOf(option)])}
          />
        ) : (
          <BackLink href="/">Library</BackLink>
        )}
      </PageBar>
      <main className="wrap">
        {children}
        {!hits.length && !failed && (
          <section className="empty">
            <h2>No matches</h2>
            <p>Try a shorter phrase or check the spelling.</p>
            <Link href="/references">Browse sources</Link>
          </section>
        )}
        {shown(active).map((hit, i) => (
          <article className="result" key={hit.href + i}>
            <Link href={resultUrl(hit, query)}>
              <h2>
                <Highlight text={hit.title} q={query} />
              </h2>
              <p>
                <Highlight text={resultSnippet(hit)} q={query} />
              </p>
              <span className="action">
                {hit.collection === 'references'
                  ? hit.page
                    ? 'Read page ' + hit.page
                    : 'Read paper'
                  : (
                      { notes: 'Open note', projects: 'Open project', handbook: 'Read guide' } as Record<string, string>
                    )[hit.collection] || 'Open'}{' '}
                <Icon name="right" />
              </span>
            </Link>
            {hit.collection === 'references' && (
              <Link className="action" href={todoUrl(hit.href)}>
                <Icon name="plus" /> Add to-do
              </Link>
            )}
          </article>
        ))}
      </main>
    </>
  )
}
