'use client'
import { PageBar, ViewLinks } from './page-bar'
import Link from 'next/link'
import { useState, useEffect, type ReactNode } from 'react'
import { todoUrl } from '@/src/core/links'
import { Icon, Book } from './icon'
import { resultSnippet, resultUrl, searchParamsFor } from './passages'

type Paper = { id: string; title: string; updatedAt: string; method: string }
type Hit = { title: string; snippet: string; collection: string; href: string; page: number | null; passage?: string }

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
  const terms = new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu))
  return text
    .split(/([\p{L}\p{N}]+)/gu)
    .map((part, index) => (terms.has(part.toLowerCase()) ? <mark key={index}>{part}</mark> : part))
}

export function Results({
  hits,
  query,
  children,
  failed,
  scope,
  offset,
  more,
}: {
  hits: Hit[]
  query: string
  children: ReactNode
  failed?: boolean
  scope?: string
  offset: number
  more: boolean
}) {
  const url = (scope?: string, offset?: number) => '/' + searchParamsFor(query, { scope, offset })
  return (
    <>
      <PageBar>
        <ViewLinks
          label="Filter results"
          current={url(scope)}
          links={[
            ['All', url()],
            ['Papers', url('references')],
            ['Notes', url('notes')],
            ['Help', url('handbook')],
          ]}
        />
      </PageBar>
      <main className="wrap">
        {children}
        {hits.length > 0 && (
          <p className="meta">
            {failed ? 'Title matches' : 'QMD · ' + (labels[scope ?? ''] || 'All collections')} · {offset + 1}–
            {offset + hits.length}
            {offset + hits.length === 100 && ' · Showing the first 100 matches'}
          </p>
        )}
        {!hits.length && (!failed || !scope || scope === 'references') && (
          <section className="empty">
            <h2>{failed ? 'No matching paper titles' : 'No matches'}</h2>
            <p>Try a shorter phrase or check the spelling.</p>
            <Link href="/references">Browse sources</Link>
          </section>
        )}
        {hits.map((hit, i) => (
          <article
            className="result"
            id={hit.collection === 'references' ? 'result-' + hit.href.slice('/references/'.length) : undefined}
            key={hit.href + i}
          >
            <Link href={resultUrl({ ...hit, scope, offset }, query)}>
              <h2>
                <Highlight text={hit.title} q={query} />
              </h2>
              {resultSnippet(hit) && (
                <p>
                  <Highlight text={resultSnippet(hit)} q={query} />
                </p>
              )}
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
        {(offset > 0 || more) && (
          <nav className="row" aria-label="Result pages">
            {offset > 0 && (
              <Link className="action" href={url(scope, offset - 20)}>
                ← Previous results
              </Link>
            )}
            {more && (
              <Link className="action" href={url(scope, offset + 20)}>
                Next results →
              </Link>
            )}
          </nav>
        )}
      </main>
    </>
  )
}
