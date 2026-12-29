'use client'
import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { links, wordCount, type Target } from '@/src/core/links'
import type { Note } from '@/src/core/notes'
import { CreateEntry } from './create-entry'
import { SaveMarkdownCopy } from './markdown-copy'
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
  const [cited, setCited] = useState(() => note?.citations?.works.map(w => w.sourceSha256) ?? [])
  const { count, items } = useMemo(() => ({ count: wordCount(body), items: links(body) }), [body])
  const citations = note?.highlights ?? []
  const papers = new Set(citations.map((h) => '/references/' + h.referenceId))
  const related = targets.filter((t) => items.has(t.href) || papers.has(t.href) || (t.sourceSha256 && cited.includes(t.sourceSha256)))
  const mentioned = related.filter((t) => t.kind === 'Citation')
  const linked = related.filter((t) => t.kind !== 'Citation')
  return (
    <div className="note-workspace">
      <div className="note-column">
        {note?.citationProblem && <p role="alert" className="banner">One or more citation links changed or lost their details. Check the original draft before relying on them.</p>}
        {edit && <CreateEntry kind="note" note={note} targets={targets} onChange={setBody} onCited={setCited} />}
        {children}
      </div>
      <aside aria-label="Note details" className="note-details">
        <div id="evidence-slot" />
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
        <SaveMarkdownCopy note={note} edit={edit} />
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
        {(linked.length > 0 || edit) && (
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
        )}
        {citations.length + mentioned.length > 0 && (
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
          </section>
        )}
        {connections}
      </aside>
    </div>
  )
}
