'use client'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { citationPrefix } from '@/src/core/citations'
import type { ChosenEvidence, Citations } from '@/src/core/citation-types'
import { EvidencePanel } from './evidence-panel'
import { CitationList } from './citation-list'

export function useCitationInspector(citations?: Citations) {
  const [inspection, setInspection] = useState<ChosenEvidence>()
  const [message, setMessage] = useState('')
  const origin = useRef<{ element: HTMLElement; scroll: number } | null>(null)
  useEffect(() => {
    const anchor = origin.current?.element
    if (!inspection || !anchor) return
    const range = document.createRange()
    range.selectNodeContents(anchor)
    if (CSS.highlights) CSS.highlights.set('checking-citation', new Highlight(range))
    const frame = requestAnimationFrame(() => {
      if (!anchor.isConnected) return
      const bounds = anchor.getBoundingClientRect()
      const bar = document.querySelector('.app-topbar')?.getBoundingClientRect().bottom ?? 0
      const tools = anchor.closest('.editor-frame')?.querySelector('.editor-tools')?.getBoundingClientRect().bottom ?? 0
      const panel = document.querySelector('.evidence-panel')?.getBoundingClientRect()
      const bottom = panel && panel.width >= innerWidth - 2 ? panel.top : innerHeight
      const top = Math.max(bar, tools)
      if (bounds.top < top || bounds.bottom > bottom)
        window.scrollBy(0, bounds.top - top - Math.max(0, (bottom - top - bounds.height) / 2))
    })
    return () => {
      cancelAnimationFrame(frame)
      CSS.highlights?.delete('checking-citation')
    }
  }, [inspection])
  function inspect(event: MouseEvent) {
    if (!(event.target instanceof Element)) return
    const anchor = event.target.closest('a')
    const href = anchor?.getAttribute('href')
    if (!anchor || !href?.startsWith(citationPrefix)) return
    event.preventDefault()
    event.stopPropagation()
    const target = citations?.targets.find(t => t.id === href.slice(citationPrefix.length))
    const work = citations?.works.find(w => w.sourceSha256 === target?.sourceSha256)
    if (!target || !work) {
      setMessage('This citation has lost its destination. Check the reference or cite the source again.')
      setInspection(undefined)
      return
    }
    origin.current = { element: anchor, scroll: window.scrollY }
    setMessage('')
    setInspection({ work, target })
  }
  function close(restore = true) {
    setInspection(undefined)
    const place = origin.current
    if (restore && place) requestAnimationFrame(() => {
      place.element.focus({ preventScroll: true })
      window.scrollTo(0, place.scroll)
    })
  }
  return {
    inspect,
    close,
    panel: inspection && <EvidencePanel key={inspection.target.id} inspection={inspection} onClose={close} />,
    warning: message && <p role="alert">{message} <button type="button" className="action" onClick={() => setMessage('')}>Dismiss</button></p>,
  }
}

export function CitedDraft({ children, citations, showReferences = true }: { children: ReactNode; citations?: Citations; showReferences?: boolean }) {
  const inspector = useCitationInspector(citations)
  return (
    <>
      <div onClickCapture={inspector.inspect}>{children}</div>
      {inspector.warning}
      {showReferences && citations && <CitationList citations={citations} />}
      {inspector.panel}
    </>
  )
}
