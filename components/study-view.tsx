import { CopyArticleLink } from './copy-article-link'
import { PaperReview } from './paper-review'
import { BackLink, PageBar } from './page-bar'
import Link from 'next/link'
import { StudyReader } from './study-reader'
import { Icon } from './icon'
import type { Note } from '@/src/core/notes'
import { todoUrl } from '@/src/core/links'
import { resolveReferenceJump } from './reference-jump'
import { resolvePassage, searchParamsFor, studyPages } from './passages'
import { OpenPdf } from './open-pdf'
import { OpenSource } from './open-source'
import { highlightsForReading, readingHighlights } from '@/src/core/highlights'
import { hypothesisRoot } from '@/src/core/paths'
import { passageKey } from '@/src/core/reading'
import { isUnpagedSource } from '@/src/core/source-text'
import { readMarkdownCopy, type ReviewDraft } from '@/src/core/markdown-copy'
import { DraftViews } from './markdown-copy'
import { CitedDraft } from './citation-inspector'
import { LinkedText } from './linked-text'

function ReviewedDraft({ draft, title }: { draft: ReviewDraft; title: string }) {
  return (
    <div className="note-workspace reviewed-draft">
      <div className="note-column prose">
        {draft.title && draft.title !== title && <h2>{draft.title}</h2>}
        {draft.problem && <p className="banner" role="alert">Some citation details are missing or have changed. Check the original Markdown before relying on the links.</p>}
        <CitedDraft citations={draft.citations} showReferences={!draft.problem}>
          <LinkedText body={draft.body} review />
        </CitedDraft>
      </div>
      <aside aria-label="Evidence" className="note-details"><div id="evidence-slot" /></aside>
    </div>
  )
}

export async function StudyView({
  articleHref,
  id,
  title,
  body,
  quote,
  projects,
  method,
  query,
  jump,
  reviewBack,
  passage,
  scope,
  offset,
  project,
  updatedAt,
  notes,
  sourceSha256,
  sourceChanged,
  noteId,
  from,
  children,
  quoteIndex,
  citation,
}: {
  articleHref?: string | null
  id: string
  title: string
  body: string
  quote: { page: number; exact: string } | null
  projects: { slug: string; title: string }[]
  method: string
  query?: string
  reviewBack?: string
  jump?: { token: string; back: string }
  passage?: string
  scope?: string
  offset?: number
  project?: string
  updatedAt?: string
  notes: Note[]
  sourceSha256: string
  sourceChanged?: boolean
  noteId?: string
  from?: string
  children?: React.ReactNode
  quoteIndex: number
  citation?: { url: string; source?: string; publishedAt?: string; edition?: string }
}) {
  const unpaged = isUnpagedSource(method)
  const pages = studyPages(body, method)
  const location = jump && !sourceChanged ? resolveReferenceJump(pages, jump.token) : undefined
  const draft = !sourceChanged && method === 'local-text' ? readMarkdownCopy(pages[0].text) : null
  const lead = unpaged ? '' : body.split(/^## Page \d+/m)[0].trim()
  const missed = quote && !pages.some((p) => p.number === quote.page && p.text.includes(quote.exact))
  const { entries, problem } = await highlightsForReading(hypothesisRoot())
  const { highlights, stale } = readingHighlights(id, sourceSha256, sourceChanged ? [] : pages, entries, notes)
  const noteHref = noteId ? '/notes/' + noteId + '#quote-' + quoteIndex : undefined
  const selected = highlights.find(h => h.notes.some(n => n.href === noteHref))
  const back = noteHref && notes.some(n => n.id === noteId && n.highlights[quoteIndex]?.referenceId === id)
    ? noteHref
    : project
      ? '/projects/' + project
      : query
        ? '/' + searchParamsFor(query, { scope, offset }) + '#result-' + id
        : from === 'recent'
          ? '/references?sort=recent'
          : from === 'sources'
            ? '/references'
            : '/'
  const reader = (
    <StudyReader
      referenceId={id}
      sourceSha256={sourceSha256}
      method={method}
      pages={pages}
      notes={notes.map(({ id, title, revision }) => ({ id, title, revision }))}
      initialHighlights={highlights}
      initialActive={selected && passageKey(selected)}
      updatedAt={updatedAt}
      query={passage === undefined ? query : undefined}
      searchMatch={location ?? (query && passage && !sourceChanged ? resolvePassage(pages, query, passage, unpaged) : undefined)}
      quote={!missed ? quote : null}
      project={projects.find(p => p.slug === project)?.title ?? project}
    />
  )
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
        <BackLink href={jump?.back ?? reviewBack ?? back}>
          {jump || reviewBack ? ((jump?.back ?? reviewBack)?.startsWith('/graph') ? 'Back to graph' : 'Back to results')
            : back === noteHref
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
          {articleHref && !sourceChanged && <CopyArticleLink href={articleHref} />}
          {reviewBack && !sourceChanged && <PaperReview id={id} back={reviewBack} sourceSha256={sourceSha256} />}
          {citation && (
            <p className="meta study-citation">
              {[citation.edition, citation.source, citation.publishedAt ? `Published ${citation.publishedAt.slice(0, 10)}` : undefined]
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
          {jump && !location && (
            <p className="banner" role="alert">This citation location could not be verified. Check the original source before citing it.</p>
          )}
          {missed && (
            <p className="banner" role="alert">
              The saved quote no longer matches {unpaged ? 'this source' : `page ${quote.page}`}. Stored text:{' '}
              {quote.exact}
            </p>
          )}
          {problem && <p className="banner" role="alert">{problem}</p>}
          {sourceChanged ? <p className="banner" role="alert">The stored text has changed. Check the original source before using this copy.</p> : stale > 0 && (
            <p role="alert" className="banner">
              A saved passage no longer matches this paper. Check the original before citing it.
            </p>
          )}
          {draft ? (
            <DraftViews review={<ReviewedDraft draft={draft} title={title} />} showSource={!!quote || !!query || !!jump}>
              {reader}
            </DraftViews>
          ) : reader}
        </article>
        {children}
      </main>
    </>
  )
}
