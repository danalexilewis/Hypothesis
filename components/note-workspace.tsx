'use client'
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { links, wordCount, type Target } from '@/src/core/links'
import type { Note } from '@/src/core/notes'
import { CreateEntry } from './create-entry'
import { Icon } from './icon'

export function NoteWorkspace({
  note,
  edit,
  targets,
  children,
  connections,
  outline = [],
  unpagedReferences = [],
}: {
  note?: Note
  edit: boolean
  targets: Target[]
  children?: ReactNode
  connections?: ReactNode
  outline?: { title: string; url: string }[]
  unpagedReferences?: string[]
}) {
  const [body, setBody] = useState(note?.body ?? '')
  const { count, items } = useMemo(() => ({ count: wordCount(body), items: links(body) }), [body])
  const citations = note?.highlights ?? []
  const papers = new Set(citations.map((h) => '/references/' + h.referenceId))
  const related = targets.filter((t) => items.has(t.href) || papers.has(t.href))
  const mentioned = related.filter((t) => t.kind === 'Citation')
  const linked = related.filter((t) => t.kind !== 'Citation')
  return (
    <div className="note-workspace">
      <div className="note-column">
        {edit && <CreateEntry kind="note" note={note} targets={targets} onChange={setBody} />}
        {children}
      </div>
      <aside aria-label="Note details" className="note-details">
        <section>
          <h2>Note details</h2>
          <dl>
            <div>
              <dt>Word count</dt>
              <dd>{count}</dd>
            </div>
            {note && (
              <div>
                <dt>Updated</dt>
                <dd>
                  {new Date(note.updated).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })}
                </dd>
              </div>
            )}
          </dl>
        </section>
        {outline.length > 0 && (
          <section>
            <h2>On this page</h2>
            {outline.map((heading) => (
              <a key={heading.url} href={heading.url}>
                {heading.title}
              </a>
            ))}
          </section>
        )}
        <section>
          <h2>
            Linked items <small>{linked.length}</small>
          </h2>
          {linked.map((item) => (
            <Link key={item.href} href={item.href}>
              <Icon name={item.kind === 'Note' ? 'note' : 'library'} />
              {item.title}
            </Link>
          ))}
          {!linked.length && <p>Type @ in the editor to link a paper or another note.</p>}
        </section>
        <section>
          <h2>
            Citations <small>{citations.length + mentioned.length}</small>
          </h2>
          {citations.map((h, i) => (
            <a href={'#quote-' + i} key={i}>
              <Icon name="quote" />
              Quote {i + 1} · {unpagedReferences.includes(h.referenceId) ? 'Document' : `Page ${h.page}`}
            </a>
          ))}
          {mentioned.map((item) => (
            <Link key={item.href} href={item.href}>
              <Icon name="quote" />
              {item.title}
            </Link>
          ))}
          {!citations.length && !mentioned.length && <p>Select a passage in the library to add a quote.</p>}
        </section>
        {connections ?? (
          <section>
            <h2>Linked to-dos</h2>
            <p>Save the note to add a to-do.</p>
          </section>
        )}
      </aside>
    </div>
  )
}
