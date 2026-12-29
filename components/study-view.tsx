import { BackLink, PageBar } from './page-bar'
import Link from 'next/link'
import { QuoteSaver } from './quote-saver'
import { Icon } from './icon'
import { matchesHighlight, type Note } from '@/src/core/notes'
import { todoUrl } from '@/src/core/links'
import { studyPages } from './passages'
import { OpenPdf } from './open-pdf'
import { OpenSource } from './open-source'
import { isUnpagedSource } from '@/src/core/source-text'

export function StudyView({
  id,
  title,
  body,
  quote,
  projects,
  method,
  query,
  project,
  updatedAt,
  notes,
  sourceSha256,
  noteId,
  from,
  children,
  quoteIndex,
  citation,
}: {
  id: string
  title: string
  body: string
  quote: { page: number; exact: string } | null
  projects: { slug: string; title: string }[]
  method: string
  query?: string
  project?: string
  updatedAt?: string
  notes: Note[]
  sourceSha256: string
  noteId?: string
  from?: string
  children?: React.ReactNode
  quoteIndex: number
  citation?: { url: string; source?: string; publishedAt?: string }
}) {
  const unpaged = isUnpagedSource(method)
  const pages = studyPages(body, method)
  const lead = unpaged ? '' : body.split(/^## Page \d+/m)[0].trim()
  const missed = quote && !pages.some((p) => p.number === quote.page && p.text.includes(quote.exact))
  const annotations = notes
    .flatMap((n) =>
      n.highlights.flatMap((h, i) =>
        h.referenceId === id
          ? [
              {
                ...h,
                href: '/notes/' + n.id + '#quote-' + i,
                noteTitle: n.title,
                selected: n.id === noteId && i === quoteIndex,
                valid: matchesHighlight(h, pages.find((p) => p.number === h.page)?.text ?? '', sourceSha256),
              },
            ]
          : [],
      ),
    )
    .sort((a, b) => Number(b.selected) - Number(a.selected))
  const selected = annotations.find((a) => a.selected)
  const back = selected
    ? selected.href
    : project
      ? '/projects/' + project
      : query
        ? '/?q=' + encodeURIComponent(query)
        : from === 'recent'
          ? '/references?sort=recent'
          : from === 'sources'
            ? '/references'
            : '/'
  return (
    <>
      <PageBar
        actions={
          <>
            <Link href={todoUrl('/references/' + id)}>
              <Icon name="plus" />
              Add to-do
            </Link>
            {method !== 'shared-markdown' && !unpaged && <OpenPdf id={id} />}
            {method === 'local-text' && <OpenSource id={id} />}
          </>
        }
      >
        <BackLink href={back}>
          {selected
            ? 'Back to note'
            : project
              ? 'Back to draft'
              : query
                ? 'Back to results'
                : back === '/'
                  ? 'Library'
                  : 'Sources'}
        </BackLink>
      </PageBar>
      <main className="wrap study">
        <article>
          <h1>{title}</h1>
          {citation && (
            <p className="meta study-citation">
              {[citation.source, citation.publishedAt ? `Published ${citation.publishedAt.slice(0, 10)}` : undefined]
                .filter(Boolean)
                .join(' · ')}{' '}
              <a href={citation.url} target="_blank" rel="noreferrer">
                Open source <Icon name="external" />
              </a>
            </p>
          )}
          {lead && (
            <details className="provenance">
              <summary>Source details</summary>
              {lead.replace(/^>\s?/, '')}
            </details>
          )}
          {method === 'transcription' && (
            <p className="banner">This scan was transcribed. Check the original PDF before citing.</p>
          )}
          {(method === 'shared-markdown' || method === 'shared-text') && (
            <p className="banner">
              This text was shared by another researcher. Its source and fidelity are unverified; check the original
              before citing.
            </p>
          )}
          {missed && (
            <p className="banner" role="alert">
              The saved quote no longer matches {unpaged ? 'this source' : `page ${quote.page}`}. Stored text:{' '}
              {quote.exact}
            </p>
          )}
          {annotations.some((a) => !a.valid) && (
            <p role="alert" className="banner">
              A saved passage no longer matches this paper. Check the original before citing it.
            </p>
          )}
          <QuoteSaver
            sourceSha256={sourceSha256}
            unpaged={unpaged}
            notes={notes.map(({ id, title, revision }) => ({ id, title, revision }))}
            related={notes
              .filter((n) => n.highlights.some((h) => h.referenceId === id))
              .map(({ id, title }) => ({ id, title }))}
            referenceId={id}
            updatedAt={updatedAt}
            projects={projects}
            source={quote && !missed ? quote.page : null}
            project={project}
          >
            {pages.map((page) => {
              const passages = annotations.filter((a) => a.valid && a.page === page.number)
              const exact = page.number === quote?.page ? quote.exact : null
              const start = exact ? page.text.indexOf(exact) : -1
              return (
                <section className="page-block" key={page.number} data-page={page.number} id={'page-' + page.number}>
                  <h2>{unpaged ? 'Document text' : `Page ${page.number} of ${pages.length}`}</h2>
                  {Array.from(page.text.matchAll(/[^\n]+(?:\n[^\n]+)*/g), (block) => {
                    const raw = block[0]
                    if (raw === '<!-- furniture -->') return null
                    const image = /^!\[\]\((figures\/p\d+-\d+\.png)\)$/.exec(raw)
                    if (image) {
                      if (method === 'shared-markdown' || unpaged)
                        return (
                          <p className="meta" key={block.index}>
                            Figure not included in this text view.
                          </p>
                        )
                      return (
                        <img
                          key={block.index}
                          loading="lazy"
                          src={(process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/figures/' + id + '/' + image[1].slice(8)}
                          alt="Study figure"
                        />
                      )
                    }
                    const Tag = raw.startsWith('|') ? 'pre' : raw.startsWith('### ') ? 'h3' : 'p'
                    const offset = Tag === 'h3' ? 4 : 0
                    const text = raw.slice(offset)
                    const index = exact
                      ? start - block.index - offset
                      : query
                        ? text.toLowerCase().indexOf(query.toLowerCase())
                        : -1
                    const end = index + (exact || query || '').length
                    const from = Math.max(0, index)
                    const highlight = (exact ? start >= 0 : index >= 0) && end > from && from < text.length
                    const base = block.index + offset
                    const parts = new Set([0, text.length])
                    if (highlight) {
                      parts.add(from)
                      parts.add(Math.min(end, text.length))
                    }
                    for (const passage of passages) {
                      const pos = passage.start - base
                      if (pos > 0 && pos < text.length) parts.add(pos)
                      const until = pos + passage.exact.length
                      if (until > 0 && until < text.length) parts.add(until)
                    }
                    const cuts = Array.from(parts).sort((a, b) => a - b)
                    return (
                      <Tag key={block.index} data-offset={base}>
                        {cuts.slice(0, -1).map((pos, i) => {
                          const content = text.slice(pos, cuts[i + 1])
                          const a = passages.find((h) => h.start <= pos + base && h.start + h.exact.length > pos + base)
                          const words = a ? (
                            <Link
                              key={pos}
                              className="annotation"
                              data-selected={a.selected}
                              title={'Open note · ' + a.noteTitle}
                              href={a.href}
                            >
                              {content}
                            </Link>
                          ) : (
                            content
                          )
                          return highlight && pos >= from && pos < end ? <mark key={pos}>{words}</mark> : words
                        })}
                      </Tag>
                    )
                  })}
                </section>
              )
            })}
          </QuoteSaver>
        </article>
        {children}
      </main>
    </>
  )
}
