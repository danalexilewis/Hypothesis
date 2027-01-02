'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  passageKey, passageLocation, readingOrder, textBlocks,
  type Page, type PrivateHighlight, type ReadingHighlight, type Selection,
} from '@/src/core/reading'
import { isUnpagedSource } from '@/src/core/source-text'
import { post } from './local-api'
import { Icon } from './icon'
import { QuoteSaver } from './quote-saver'
import { ReadingSelection } from './reading-selection'
import { SourceBlock } from './reading-text'
import { useReadingNavigation } from './reading-navigation'

function NoteLinks({ item }: { item: ReadingHighlight }) {
  return item.notes.map(note => (
    <Link key={note.href} className="quote-link" href={note.href}>
      <Icon name="note" size={16} /> {note.title} · Quote {note.number}
    </Link>
  ))
}

type ReaderProps = {
  referenceId: string
  sourceSha256: string
  method: string
  pages: Page[]
  notes: { id: string; title: string; revision: string }[]
  initialHighlights: ReadingHighlight[]
  initialActive?: string
  updatedAt?: string
  quote: { page: number; exact: string } | null
  project?: string
  query?: string
  searchMatch?: Selection
}

export function StudyReader({
  referenceId, sourceSha256, method, pages, notes, initialHighlights, initialActive, updatedAt, quote, project, query, searchMatch,
}: ReaderProps) {
  const unpaged = isUnpagedSource(method)
  const reading = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const nav = useReadingNavigation(reading, referenceId, updatedAt, quote?.page)
  const [highlights, setHighlights] = useState(initialHighlights)
  const [active, setActive] = useState(initialActive)
  const [view, setView] = useState<'margin' | 'panel' | 'only'>('margin')
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editing, setEditing] = useState<ReadingHighlight>()
  const [annotation, setAnnotation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const blocks = useMemo(() => new Map(pages.map(page => [page.number, textBlocks(page, unpaged)])), [pages, unpaged])
  const location = (h: Selection) => passageLocation(blocks.get(h.page)!, h.start)
  useEffect(() => { setHighlights(initialHighlights) }, [initialHighlights])

  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.app-topbar')
    if (!bar) return
    const observer = new ResizeObserver(() => toolbar.current?.parentElement?.style.setProperty('--reader-top', bar.offsetHeight + 'px'))
    observer.observe(bar)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!selection || !CSS.highlights) return
    const selected = window.getSelection()
    if (!selected?.rangeCount || !reading.current?.contains(selected.anchorNode)) return
    CSS.highlights.set('passage', new Highlight(selected.getRangeAt(0).cloneRange()))
    return () => { CSS.highlights.delete('passage') }
  }, [selection])

  function clearSelection() {
    window.getSelection()?.removeAllRanges()
    setSelection(null)
    setError('')
  }

  async function save(p: Selection, edit?: { previous: string; annotation: string | null }) {
    if (busy) return
    setBusy(true)
    setError('')
    const { page, start, exact } = p
    const key = passageKey(p)
    try {
      const saved = await post<PrivateHighlight | null>('highlights', {
        passage: { page, start, exact, referenceId, sourceSha256 }, edit,
      })
      setHighlights(items => {
        const other = items.filter(h => passageKey(h) !== key)
        const old = items.find(h => passageKey(h) === key)
        if (saved) other.push({ ...saved, notes: old?.notes ?? [], saved: true })
        else if (old?.notes.length) other.push({ ...old, annotation: '', saved: false })
        return other.sort(readingOrder)
      })
      setActive(saved ? key : undefined)
      setStatus(!saved ? 'Highlight removed.' : edit ? 'Annotation saved.' : 'Highlight saved.')
      setEditing(undefined)
      clearSelection()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the passage. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  function annotate(h: Selection) {
    if (busy) return
    const item = highlights.find(item => passageKey(item) === passageKey(h))
    if (!item) return
    if (editing && passageKey(editing) === passageKey(item)) return
    if (editing && annotation !== editing.annotation) {
      setError('Save or cancel this annotation before opening another one.')
      return
    }
    clearSelection()
    setStatus('')
    setActive(passageKey(item))
    setEditing(item)
    setAnnotation(item.annotation)
  }
  function jump(item: ReadingHighlight) {
    const key = passageKey(item)
    nav.jump(key)
    setActive(key)
    if (view === 'only' || window.matchMedia('(max-width: 800px)').matches) setView('margin')
  }
  function changeView(next: typeof view) {
    setStatus('')
    if (next === 'only' || (next === 'panel' && window.matchMedia('(max-width: 800px)').matches)) {
      nav.openList()
      toolbar.current?.scrollIntoView({ block: 'start' })
    } else nav.closeList()
    clearSelection()
    setView(next)
  }

  const list = (
    <div className="highlight-list" data-private>
      {!highlights.length && (
        <p>Select words in the study, then right-click and choose Highlight. You can also press Alt + H.</p>
      )}
      {highlights.map(item => (
        <div className="highlight-entry" key={passageKey(item)}>
          <button type="button" className="excerpt" aria-current={active === passageKey(item) || undefined} onClick={() => jump(item)}>
            <small>{location(item)}</small>
            <span>{item.exact}</span>
          </button>
          {item.annotation && <p>{item.annotation}</p>}
          <NoteLinks item={item} />
        </div>
      ))}
    </div>
  )
  const aside = !!(selection || editing || error)
  return (
    <div className="reader study-reader">
      <div ref={toolbar} className="reading-tools" role="group" aria-label="Reading views">
        <button type="button" aria-expanded={view === 'panel'} disabled={!!editing || busy}
          onClick={() => changeView(view === 'panel' ? 'margin' : 'panel')}>
          <Icon name="quote" size={16} /> My highlights <span>{highlights.length}</span>
        </button>
        <button type="button" aria-pressed={view === 'only'} disabled={!!editing || busy}
          onClick={() => changeView(view === 'only' ? 'margin' : 'only')}>
          {view === 'only' ? 'Read full text' : 'Highlights only'}
        </button>
        {nav.origin && <button type="button" disabled={!!editing || busy} onClick={() => {
          setView('margin')
          clearSelection()
          nav.goBack()
          setActive(initialActive)
        }}><Icon name="left" size={16} /> Return to reading</button>}
        <span role="status" className="meta">{status}</span>
      </div>
      {view === 'only' && <section aria-label="Highlights only" className="highlights-only">{list}</section>}
      <div className={'reading-layout' + (view === 'panel' ? ' panel-open' : '')} hidden={view === 'only'}>
        <div ref={reading} className="reading" tabIndex={-1}>
          {pages.map(page => {
            const passages = highlights.filter(h => h.page === page.number)
            const quoteAt = quote?.page === page.number ? page.text.indexOf(quote.exact) : -1
            return (
              <section className="page-block" key={page.number} data-page={page.number} id={'page-' + page.number}>
                <h2>{unpaged ? 'Document text' : 'Page ' + page.number + ' of ' + pages.length}</h2>
                {blocks.get(page.number)!.map(block => {
                  const { start, text } = block
                  if (text === '<!-- furniture -->') return null
                  const image = /^!\[\]\((figures\/p\d+-\d+\.png)\)$/.exec(text)
                  if (image) {
                    if (method === 'shared-markdown' || unpaged)
                      return <p className="meta" key={start}>Figure not included in this text view.</p>
                    return <img key={start} loading="lazy" src={(process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/figures/' + referenceId + '/' + image[1].slice(8)} alt="Study figure" />
                  }
                  const hits = passages.filter(h => h.start < start + text.length && h.start + h.exact.length > start)
                  const here = hits.filter(h => h.start >= start && (h.annotation || h.notes.length))
                  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
                  const match = quote && quoteAt >= 0 ? { ...quote, start: quoteAt }
                    : searchMatch?.page === page.number ? searchMatch
                    : query && at >= 0 ? { page: page.number, start: start + at, exact: query } : undefined
                  return (
                    <div key={start} className="source-row">
                      <SourceBlock block={block} highlights={hits} active={active} match={match} onOpen={annotate} />
                      {here.length > 0 && !aside && view === 'margin' && (
                        <aside className="passage-margin" data-private aria-label="Passage annotations">
                          {here.map(item => (
                            <div key={passageKey(item)}>
                              {item.annotation && <button type="button" onClick={() => annotate(item)}>{item.annotation}</button>}
                              <NoteLinks item={item} />
                            </div>
                          ))}
                        </aside>
                      )}
                    </div>
                  )
                })}
              </section>
            )
          })}
        </div>
        <ReadingSelection reading={reading} pages={pages} busy={busy || !!editing}
          onSelect={value => { setSelection(value); setError(''); setStatus('') }}
          onHighlight={p => void save(p)} onError={setError} />
        {aside ? (
          <aside className="margin-note saver selecting" data-private aria-label={editing ? 'Edit highlight' : 'Selected passage'}>
            {editing ? (
              <>
                <h2>{location(editing)}</h2>
                <blockquote>“{editing.exact}”</blockquote>
                <label>
                  Private annotation (optional)
                  <textarea autoFocus className="field" rows={4} value={annotation} disabled={busy}
                    onChange={event => setAnnotation(event.target.value)} />
                </label>
                <button type="button" disabled={busy} onClick={() => void save(editing, { previous: editing.annotation, annotation })}>
                  Save annotation
                </button>
                <button type="button" className="action" disabled={busy} onClick={() => {
                  setEditing(undefined)
                  setError('')
                }}>Cancel</button>
                <NoteLinks item={editing} />
                {editing.saved && !editing.notes.length &&
                  <button type="button" className="action" disabled={busy}
                    onClick={() => void save(editing, { previous: editing.annotation, annotation: null })}>Remove highlight</button>}
              </>
            ) : selection && (<>
              <button type="button" className="touch-only highlight-touch" disabled={busy} onClick={() => void save(selection)}>Highlight</button>
              <QuoteSaver key={passageKey(selection)} referenceId={referenceId} sourceSha256={sourceSha256}
                unpaged={unpaged} notes={notes} selection={selection} clear={clearSelection}
                busy={busy} setBusy={setBusy} />
            </>)}
            {error && <p role="alert">{error}{!editing && <button className="action" onClick={clearSelection}>Dismiss</button>}</p>}
          </aside>
        ) : view === 'panel' ? (
          <aside className="highlight-panel" aria-label="My highlights">{list}</aside>
        ) : !highlights.some(h => h.annotation || h.notes.length) && (
          <aside className="reader-hint">
            {quote && project ? <p>The marked text matches the quote in {project}.</p>
              : <><p className="touch-only">Select words, then choose Highlight. Tap a highlight to add a private annotation.</p><p className="mouse-only">Select words and right-click to highlight, or press <kbd>Alt + H</kbd>. Click a highlight to add a private annotation.</p></>}
          </aside>
        )}
      </div>
    </div>
  )
}
