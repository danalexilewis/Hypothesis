import Link from 'next/link'
import { readFile } from 'node:fs/promises'
import { hypothesisRoot, sha256 } from '@/src/core/paths'
import { readTrails } from '@/src/core/reference-trails'
import { readAccess } from '@/src/core/reference-access'
import { readReviews } from '@/src/core/reference-reviews'
import { ReviewActions, ReviewFilter } from './reference-review'
import { FindReference, ReferenceAdded } from './find-reference'
import { loadIndexStatus, loadManifest } from '@/src/core/store'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { matchesSourceText } from '@/src/core/source-integrity'
import { studyPages, isUnpagedSource } from '@/src/core/source-text'
import { referenceJump } from './reference-jump'
import { eligibleForCrossref } from '@/src/core/crossref'
import { CrossrefMatch } from './crossref-match'
import { ReferenceMatch } from './reference-match'
import styles from './reference-trails.module.css'

export type TrailParams = { review?: string; paper?: string; q?: string; work?: string; filter?: string; page?: string }
const labels = { missing: 'Missing', available: 'In library', unresolved: 'Needs matching', retry: 'Retry list' }
const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')

export async function ReferenceTrails({
  params,
  search,
  ids,
}: {
  params: TrailParams
  search?: string
  ids?: string[]
}) {
  if (ids && !ids.length) return null
  const root = hypothesisRoot()
  const result = await readTrails(root, ids ? new Set(ids) : undefined).catch(() => null)
  if (!result) return <p role="alert">Reference counts are unavailable. Rebuild the index and try again.</p>
  const { trails: all, works, hashes } = result
  if (search && !all.length) return null
  const graph = new URLSearchParams({ view: 'references' })
  const paper = !search && typeof params.paper === 'string' && params.paper
  if (paper) graph.set('paper', paper)
  if (!search && typeof params.q === 'string' && params.q) graph.set('q', params.q)
  const base = search ?? '/graph?' + graph
  const question = new URLSearchParams(base.split('?')[1]).get('q') ?? ''
  const [reviews, index, access] = await Promise.all([
    readReviews(
      root,
      question,
      all.map((t) => t.work),
    ).catch(() => null),
    loadIndexStatus(root).catch(() => null),
    readAccess(
      root,
      all.map((t) => t.work),
    ).catch(() => null),
  ])
  const states = ['all', 'unchecked', 'later', 'checked']
  const status = (reviews && states.find((s) => s === params.review)) || 'all'
  const trails = status === 'all' ? all : all.filter((t) => reviews?.get(t.work.id)?.state === status)

  const filters = ['missing', 'available', 'unresolved', 'retry'] as const
  const filter = filters.find((f) => f === params.filter) ?? (search ? 'missing' : 'all')
  const group = (tab: (typeof filters)[number]) =>
    trails.filter((t) => (tab === 'retry' ? t.state === 'missing' && access?.has(t.work.id) : t.state === tab))
  const visible = filter === 'all' ? trails : group(filter)
  const limit = search ? 1 : 12
  // A confirmed DOI can merge into an existing work on a different results page.
  const selectedIndex = params.work ? visible.findIndex((t) => t.work.id === params.work) : -1
  const page =
    selectedIndex >= 0
      ? Math.floor(selectedIndex / limit) + 1
      : Math.max(1, Math.min(Math.ceil(visible.length / limit), Number.parseInt(params.page ?? '1') || 1))
  const slice = visible.slice((page - 1) * limit, page * limit)
  const url = (tab: string, num = 1, work?: string, review = status) => {
    const query = new URLSearchParams(base.slice(base.indexOf('?') + 1))
    if (review !== 'all') query.set('review', review)
    if (tab !== 'all') query.set('filter', tab)
    if (num > 1) query.set('page', String(num))
    if (work) query.set('work', work)
    return base.split('?')[0] + '?' + query + '#' + (work ? 'reference-' + sha256(work).slice(0, 16) : 'citations')
  }

  const selected = slice.find((t) => t.work.id === params.work)
  const docs = selected ? (await loadManifest(root)).documents : {}
  return (
    <section className={styles.panel} id="citations" aria-label="Cited works">
      <ReferenceAdded indexed={index?.ok} from={url(filter, page)} key={base}>
        <div className={styles.top}>
          <h2>
            {search
              ? 'References in these results'
              : paper
                ? 'References from ' +
                  ([...works.values()].find((w) => w.sourceIds.includes(paper))?.title ?? 'this paper')
                : 'Cited works'}
          </h2>
          {(search || paper) && (
            <Link href={'/graph?view=references' + (question ? '&q=' + encodeURIComponent(question) : '')}>
              Whole library →
            </Link>
          )}
        </div>
        <p className="meta">
          {ids ? 'Based on ' + count(new Set(ids).size, 'paper') + ' on this page. ' : 'Across the library. '}Counts use
          numbered bibliographies. Only resolved in-text markers count as mentions.
        </p>
        {!search && result.skipped > 0 && (
          <p className="meta">{count(result.skipped, 'source')} excluded because the text could not be verified.</p>
        )}
        {!reviews && <p role="alert">Review history unavailable. Reload to try again.</p>}
        <ReviewFilter
          key={filter + status}
          value={status}
          question={question}
          links={Object.fromEntries(states.map((s) => [s, url(filter, 1, undefined, s)]))}
        >
          <nav className={styles.tabs} aria-label="Reference availability">
            {!search && (
              <Link aria-current={filter === 'all' ? 'page' : undefined} href={url('all')}>
                All ({trails.length})
              </Link>
            )}
            {filters.map((f) => (
              <Link key={f} href={url(f)} aria-current={filter === f ? 'page' : undefined}>
                {labels[f]} ({f === 'retry' && !access ? '–' : group(f).length})
              </Link>
            ))}
          </nav>
          {!access && <p role="alert">Retry list unavailable. Reload to try again.</p>}
          {filter === 'retry' && access && (
            <p className="meta">
              {visible.length
                ? 'Choose Find article to try again. Adding the PDF removes it from this list.'
                : 'No papers to retry in this view. Choose Find article on a missing reference, then Retry later.'}{' '}
              {ids && (
                <Link
                  href={'/graph?view=references&filter=retry' + (question ? '&q=' + encodeURIComponent(question) : '')}
                >
                  View the full retry list →
                </Link>
              )}
            </p>
          )}
          {filter === 'unresolved' && visible.length > 0 && (
            <p className="meta">
              Choose Find DOI to compare Crossref records, or open a citation to match a paper in your library.
            </p>
          )}
          {filter !== 'retry' && !visible.length && (
            <p className="meta">
              {all.length ? 'No references in this group.' : 'No numbered references detected yet.'}
            </p>
          )}
          {slice.map((trail) => {
            const { work, entries, state, papers, mentions, total } = trail
            const review = reviews?.get(work.id)
            const expanded = trail === selected
            const back = url(filter, page, work.id)
            const target = work.sourceIds[0]
            const title = work.title.replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '')
            return (
              <article key={work.id} className={styles.work} id={'reference-' + sha256(work.id).slice(0, 16)}>
                <div className={styles.stats}>
                  <strong>Cited by {count(papers, 'paper')}</strong>
                  <span>{mentions ? count(mentions, 'in-text mention') : 'Locations unavailable'}</span>
                  {ids && total > papers && <span>{total} citing papers library-wide</span>}
                  {!search && <span>{labels[state]}</span>}
                  {state === 'missing' && filter !== 'retry' && access?.has(work.id) && <span>On retry list</span>}
                </div>
                <h3>{title || work.title}</h3>
                {entries.some((e) => e.crossref) && (
                  <p className="meta">
                    DOI confirmed · {work.doi}.{' '}
                    {expanded ? 'Undo beside the original citation below.' : 'Open citations to undo.'}
                  </p>
                )}
                {entries.some((e) => e.manual) && <p className="meta">Includes a match you confirmed</p>}
                {review && (
                  <ReviewActions
                    review={review}
                    title={title}
                    workId={work.id}
                    question={question}
                    sourceSha256={state === 'available' ? hashes.get(target) : undefined}
                  />
                )}
                <div className="row">
                  {state === 'unresolved' && eligibleForCrossref(entries[0]) && (
                    <CrossrefMatch
                      entry={entries[0].id}
                      sourceSha256={entries[0].sourceSha256}
                      reference={entries[0].text}
                      returnTo={base}
                    />
                  )}
                  {state === 'missing' && (
                    <FindReference
                      workId={work.id}
                      doi={work.doi}
                      pmid={work.pmid}
                      title={title}
                      savedAt={access ? access.get(work.id) : null}
                    />
                  )}
                  <Link
                    className="action"
                    prefetch={false}
                    aria-expanded={expanded}
                    href={expanded ? url(filter, page) : back}
                  >
                    {expanded ? 'Hide citations' : 'See where it’s cited'}
                  </Link>
                  {target && state === 'available' && (
                    <Link
                      href={
                        '/references/' +
                        target.split('/').map(encodeURIComponent).join('/') +
                        '?reviewFrom=' +
                        encodeURIComponent(back)
                      }
                    >
                      Open paper →
                    </Link>
                  )}
                  {state === 'missing' && work.doi && (
                    <a
                      href={'https://doi.org/' + encodeURIComponent(work.doi).replace('%2F', '/')}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Open DOI ↗
                    </a>
                  )}
                  {state === 'missing' && work.pmid && (
                    <a href={'https://pubmed.ncbi.nlm.nih.gov/' + work.pmid + '/'} rel="noreferrer" target="_blank">
                      PubMed ↗
                    </a>
                  )}
                </div>
                {expanded && (
                  <div className={styles.locations}>
                    {entries.map(async (entry) => {
                      const doc = docs[entry.sourceId]
                      if (!doc) return null
                      const parsed = await readFile(doc.markdownPath, 'utf8')
                        .then(parseFrontmatter)
                        .catch(() => null)
                      const pages =
                        parsed &&
                        doc.sourceSha256 === entry.sourceSha256 &&
                        matchesSourceText(parsed, doc.method, entry.sourceSha256)
                          ? studyPages(parsed.body, doc.method)
                          : []
                      const unpaged = isUnpagedSource(doc.method)
                      const anchor = (span: typeof entry.span) =>
                        'reference-' + entry.id + '-' + span.page + '-' + span.start
                      const jump = (span: typeof entry.span) =>
                        referenceJump(entry.sourceId, entry.sourceSha256, span, back.split('#')[0] + '#' + anchor(span))
                      const valid = (span: typeof entry.span) => {
                        const text = pages.find((p) => p.number === span.page)?.text
                        return text && text.slice(span.start, span.start + span.length) === span.exact
                          ? text
                          : undefined
                      }
                      return (
                        <section className={styles.source} key={entry.id} id={'citation-' + entry.id}>
                          <h4>{doc.title}</h4>
                          {valid(entry.span) ? (
                            <Link id={anchor(entry.span)} prefetch={false} href={jump(entry.span)}>
                              Reference {entry.label}
                              {unpaged ? '' : ' · p. ' + entry.span.page}
                            </Link>
                          ) : (
                            <p role="alert">Reference changed. Reload to verify.</p>
                          )}
                          {entry.crossref && (
                            <CrossrefMatch
                              entry={entry.id}
                              sourceSha256={entry.sourceSha256}
                              reference={entry.text}
                              returnTo={base}
                              undoDoi={entry.crossref}
                            />
                          )}
                          {entry.manual && <p>Confirmed manually · {entry.text}</p>}
                          {!entry.mentions.length && <p className="meta">Locations unavailable</p>}
                          {entry.mentions.map((span, i) => {
                            const text = valid(span)
                            const end = span.start + span.length
                            if (!text) return <p key={i}>Location unavailable</p>
                            const start = Math.max(text.lastIndexOf('\n', span.start - 1) + 1, span.start - 84)
                            const stop = text.indexOf('\n', end)
                            return (
                              <Link
                                id={anchor(span)}
                                className={styles.mention}
                                key={i}
                                prefetch={false}
                                href={jump(span)}
                              >
                                <span>
                                  {unpaged ? 'Text' : 'p. ' + span.page} · {i + 1}
                                </span>
                                <span>
                                  {text.slice(start, span.start)}
                                  <mark>{span.exact}</mark>
                                  {text.slice(end, Math.min(stop < 0 ? text.length : stop, end + 70))}
                                </span>
                              </Link>
                            )
                          })}
                          {(entry.manual || state === 'unresolved') && (
                            <ReferenceMatch
                              entry={entry.id}
                              sourceSha256={entry.sourceSha256}
                              choices={
                                entry.manual
                                  ? undefined
                                  : [...works.values()]
                                      .filter((w) => w.id !== entry.citingWorkId && w.sourceIds.length)
                                      .map((w) => ({
                                        title: w.title,
                                        id: w.sourceIds[0],
                                        hash: hashes.get(w.sourceIds[0])!,
                                      }))
                              }
                            />
                          )}
                        </section>
                      )
                    })}
                  </div>
                )}
              </article>
            )
          })}
          {visible.length > limit && (
            <nav className="row" aria-label="Reference pages">
              {page > 1 && (
                <Link className="action" href={url(filter, page - 1)}>
                  ← Previous references
                </Link>
              )}
              <span className="meta">
                {page} / {Math.ceil(visible.length / limit)}
              </span>
              {page * limit < visible.length && (
                <Link className="action" href={url(filter, page + 1)}>
                  More references →
                </Link>
              )}
            </nav>
          )}
        </ReviewFilter>
      </ReferenceAdded>
    </section>
  )
}
