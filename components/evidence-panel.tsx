'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { post } from './local-api'
import { Icon } from './icon'
import { selectedPassage, SourceBlock } from './reading-text'
import { isUnpagedSource } from '@/src/core/source-text'
import { passageLocation, textBlocks, type Selection } from '@/src/core/reading'
import type { ChosenEvidence, EvidenceMatch, EvidencePreview, EvidenceResults } from '@/src/core/citation-types'

type PanelProps = {
  claim?: string
  inspection?: ChosenEvidence
  onClose: () => void
  onCite?: (preview: EvidencePreview) => Promise<void>
}

export function EvidencePanel(props: PanelProps) {
  const slot = document.getElementById('evidence-slot')
  return slot ? createPortal(<EvidenceContent {...props} />, slot) : null
}

function EvidenceContent({ claim, inspection, onClose, onCite }: PanelProps) {
  const [query, setQuery] = useState('')
  const [savedOnly, setSavedOnly] = useState(false)
  const [results, setResults] = useState<EvidenceResults>()
  const [preview, setPreview] = useState<EvidencePreview>()
  const [expanded, setExpanded] = useState(false)
  const [selected, setSelected] = useState<Selection>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const reading = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const lastResult = useRef<HTMLButtonElement | null>(null)
  const resultsScroll = useRef(0)
  const readingSpot = useRef<{ block: Element; top: number } | null>(null)
  const evidence = preview?.source
  const passage = preview?.passage
  const unpaged = isUnpagedSource(evidence?.method)
  const pages = useMemo(() => evidence?.pages.map(page => ({
    ...page, blocks: textBlocks(page, unpaged),
  })) ?? [], [evidence, unpaged])
  const location = passage ? passageLocation(pages.find(p => p.number === passage.page)!.blocks, passage.start) : 'Whole work'

  function resizeReader(full: boolean) {
    const source = reading.current
    if (source) {
      const bounds = source.getBoundingClientRect()
      const visible = (element: Element) => {
        const rect = element.getBoundingClientRect()
        return rect.bottom > bounds.top && rect.top < bounds.bottom
      }
      const mark = source.querySelector('mark')
      const block = mark && visible(mark) ? mark : [...source.querySelectorAll('[data-offset]')].find(visible)
      if (block) readingSpot.current = { block, top: block.getBoundingClientRect().top - bounds.top }
    }
    setExpanded(full)
  }

  useEffect(() => {
    if (inspection || preview) return
    let current = true
    setLoading(true)
    setError('')
    const timeout = setTimeout(() => {
      post<EvidenceResults>('evidence', { action: 'find', query }).then(value => {
        if (current) setResults(value)
      }).catch(() => {
        if (current) setError('Could not search the library. Try a different search or reopen the panel.')
      }).finally(() => { if (current) setLoading(false) })
    }, query ? 250 : 0)
    return () => { current = false; clearTimeout(timeout) }
  }, [query, inspection, preview])

  useEffect(() => {
    if (!inspection) return
    let current = true
    setLoading(true)
    post<EvidencePreview>('evidence', { action: 'inspect', ...inspection })
      .then(value => { if (current) setPreview(value) })
      .catch(err => { if (current) setError(err.message) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [inspection])

  // Keep one reader mounted so that opening the full source preserves the
  // selection and scroll position. A modal dialog sits above both app bars.
  useEffect(() => {
    const element = panel.current!
    if (element.open) element.close()
    if (expanded) element.showModal()
    else element.show()
    const source = reading.current
    const spot = readingSpot.current
    if (source && spot) {
      const offset = Math.min(spot.top, source.clientHeight / 2)
      source.scrollTop += spot.block.getBoundingClientRect().top - source.getBoundingClientRect().top - offset
      readingSpot.current = null
    }
    source?.focus({ preventScroll: true })
  }, [expanded])

  useEffect(() => {
    const element = panel.current
    if (!element) return
    if (window.matchMedia('(max-width: 860px)').matches) element.scrollIntoView({ block: 'nearest' })
    ;(search.current ?? element.querySelector('button'))?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!preview || !reading.current) return
    const source = reading.current
    const mark = source.querySelector('mark')
    source.scrollTop = mark ? mark.getBoundingClientRect().top - source.getBoundingClientRect().top +
      source.scrollTop - source.clientHeight / 3 : 0
  }, [preview])

  useEffect(() => {
    if (!evidence) return
    function select() {
      const root = reading.current
      const current = window.getSelection()
      if (!root || !current?.rangeCount || !root.contains(current.anchorNode)) return
      const exact = selectedPassage(root, evidence!.pages)
      setSelected(exact ?? undefined)
      setError(!exact && !current.isCollapsed ? 'Choose words within one section or page.' : '')
    }
    document.addEventListener('selectionchange', select)
    return () => document.removeEventListener('selectionchange', select)
  }, [evidence])

  async function open(match: EvidenceMatch, trigger: HTMLButtonElement) {
    lastResult.current = trigger
    resultsScroll.current = trigger.closest('.evidence-results')?.scrollTop ?? 0
    setBusy(true)
    setError('')
    try {
      setPreview(await post<EvidencePreview>('evidence', { action: 'preview', ...match }))
      setSelected(undefined)
      requestAnimationFrame(() => reading.current?.focus({ preventScroll: true }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the source.')
    } finally {
      setBusy(false)
    }
  }
  async function cite(selection?: Selection) {
    if (!onCite || !evidence || busy) return
    setBusy(true)
    setError('')
    try {
      await onCite({ source: evidence, passage: selection })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach this citation. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  const matches = results?.matches.filter(m => !savedOnly || m.saved) ?? []
  return (
    <dialog ref={panel} className={'evidence-panel' + (expanded ? ' expanded' : '')}
      aria-label={inspection ? 'Citation details' : 'Find evidence'}
      onCancel={event => { event.preventDefault(); resizeReader(false) }}
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) {
          event.preventDefault()
          if (expanded) resizeReader(false)
          else onClose()
        }
      }}
    >
      <div className="evidence-heading">
        <h2>{inspection ? 'Citation details' : 'Find evidence'}</h2>
        <button type="button" disabled={busy} className="evidence-action" onClick={onClose}>
          <Icon name="left" size={16} /> Return to draft
        </button>
      </div>
      {claim && <blockquote className="selected-claim">{claim}</blockquote>}
      {!inspection && (
        <div className="evidence-search" hidden={!!preview}>
          <input type="search" ref={search} className="field" aria-label="Search local sources" placeholder="Search titles or words"
            value={query} onChange={event => setQuery(event.target.value)} maxLength={1000} />
          <div className="evidence-actions" role="group" aria-label="Search scope">
            <button type="button" className="evidence-action" aria-pressed={!savedOnly} onClick={() => setSavedOnly(false)}>All sources</button>
            <button type="button" className="evidence-action" aria-pressed={savedOnly} onClick={() => setSavedOnly(true)}>My highlights</button>
          </div>
          {results?.incomplete && !loading && <p role="status">Search is incomplete. You can still check saved highlights and source titles.</p>}
          {results?.highlightProblem && !loading && <p role="alert">{results.highlightProblem}</p>}
          {loading && <p role="status">Searching your library…</p>}
          {!loading && !matches.length && !error && <p>{query ? 'No matching passages found.' : savedOnly ? 'No saved highlights yet.' : 'Import a source to start citing.'}</p>}
          <div className="evidence-results" data-private aria-busy={loading}>
            {matches.map(item => (
              <button type="button" key={item.referenceId + '-' + (item.passage ?
                [item.passage.page, item.passage.start, item.passage.exact.length].join('-') : 'work')}
                disabled={busy || loading} onClick={event => void open(item, event.currentTarget)}>
                <small>{item.saved ? 'My highlight · ' : ''}{item.location ?? 'Whole work'}</small>
                <strong>{item.title}</strong>
                {item.passage && <span>{item.passage.exact}</span>}
              </button>
            ))}
            {results?.more && !savedOnly && <p>Refine your search or open a whole work to see more passages.</p>}
          </div>
        </div>
      )}
      {inspection && !preview && <div><strong>{inspection.work.title}</strong>{loading && <p role="status">Checking this library…</p>}</div>}
      {evidence && (
        <>
          <div className="evidence-source">
            <div className="evidence-heading">
              {!inspection && <button type="button" className="evidence-action" disabled={busy} onClick={() => {
                setError('')
                setPreview(undefined)
                setExpanded(false)
                requestAnimationFrame(() => {
                  lastResult.current?.focus({ preventScroll: true })
                  const list = panel.current?.querySelector('.evidence-results')
                  if (list) list.scrollTop = resultsScroll.current
                })
              }}>All results</button>}
              <button type="button" className="evidence-action" aria-expanded={expanded}
                onClick={() => resizeReader(!expanded)}>{expanded ? 'Show beside draft' : 'Open full source'}</button>
            </div>
            <h3>{evidence.work.title}</h3>
            <small>{location}</small>
            {evidence.work.unverified && <p className="banner">Unverified text. Check the original before citing.</p>}
          </div>
          <div className="reading evidence-reading" tabIndex={0} role="region" aria-label="Source text" ref={reading}>
            {pages.map(page => (
              <section key={page.number} data-page={page.number}>
                {!unpaged && <h4>Page {page.number}</h4>}
                {page.blocks.map(block => (
                  <SourceBlock key={block.start} block={block} match={page.number === passage?.page ? passage : undefined} />
                ))}
              </section>
            ))}
          </div>
          {onCite && (
            <div className="citation-actions">
              {selected ? <p className="selection-excerpt">“{selected.exact}”</p>
                : !passage && <p>Select words in the source to cite a passage.</p>}
              <div className="evidence-actions">
                {(selected || passage) && <button type="button" disabled={busy} onMouseDown={event => event.preventDefault()} onClick={() => void cite(selected ?? passage)}>Cite passage</button>}
                <button className={selected || passage ? 'evidence-action' : ''} type="button" disabled={busy} onClick={() => void cite()}>Cite whole work</button>
              </div>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  )
}
