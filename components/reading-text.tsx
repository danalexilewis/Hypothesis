import type { ReactNode } from 'react'
import { passageKey, type TextBlock, type Page, type Selection } from '@/src/core/reading'

export function selectedPassage(root: HTMLElement, pages: Page[]): Selection | null {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const page = (range.startContainer.parentElement?.closest<HTMLElement>('[data-page]'))
  if (!page || !page.contains(range.endContainer)) return null
  const source = pages.find(p => p.number === Number(page.dataset.page))
  if (!source) return null

  // DOM ranges count a CRLF as a single line break. Map both ends back
  // independently so inter-paragraph whitespace comes from the source.
  function offset(node: Node, position: number) {
    const element = node instanceof Element ? node : node.parentElement
    const block = element?.closest<HTMLElement>('[data-offset]')
    if (!block) return null
    const prefix = range.cloneRange()
    prefix.selectNodeContents(block)
    prefix.setEnd(node, position)
    const base = Number(block.dataset.offset)
    const length = prefix.toString().length
    let index = base
    for (let i = 0; i < length; i++) {
      if (source!.text.startsWith('\r\n', index)) index++
      index++
    }
    return index
  }
  const from = offset(range.startContainer, range.startOffset)
  const to = offset(range.endContainer, range.endOffset)
  if (from == null || to == null || to <= from || to > source.text.length) return null
  const raw = source.text.slice(from, to)
  const exact = raw.trim()
  if (!exact) return null
  // Refuse a range spanning hidden source markup, figures or margin text.
  if (range.toString().replace(/\s/g, '') !== exact.replace(/\s/g, '')) return null
  return { page: source.number, start: from + raw.length - raw.trimStart().length, exact }
}

export function SourceBlock({
  block, highlights = [], active, match, onOpen,
}: {
  block: TextBlock
  highlights?: Selection[]
  active?: string
  match?: Selection
  onOpen?: (selection: Selection) => void
}) {
  const { start, text } = block
  const Tag = block.heading ? 'h3' : text.startsWith('|') ? 'pre' : 'p'
  const end = start + text.length
  const cuts = new Set<number>([start, end])
  for (const h of match ? [...highlights, match] : highlights) {
    if (h.start > start && h.start < end) cuts.add(h.start)
    const last = h.start + h.exact.length
    if (last > start && last < end) cuts.add(last)
  }
  const boundaries = [...cuts].sort((a, b) => a - b)
  return (
    <Tag data-offset={start} tabIndex={-1}>
      {boundaries.slice(0, -1).map((at, index) => {
        const covers = (h: Selection) => h.start <= at && h.start + h.exact.length > at
        const marked = highlights.filter(covers)
        const selected = marked.find(h => passageKey(h) === active)
        const h = selected ?? marked[0]
        let words: ReactNode = text.slice(at - start, boundaries[index + 1] - start).replace(/\r\n?/g, '\n')
        if (h && onOpen) {
          const open = () => onOpen(h)
          words = (
            <span
              key={at}
              className="annotation"
              data-keys={marked.map(passageKey).join(' ')}
              data-selected={!!selected}
              title="Open private annotation"
              data-private
              role="button"
              tabIndex={0}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  open()
                }
              }}
              onClick={() => { if (window.getSelection()?.isCollapsed !== false) open() }}
            >{match && covers(match) ? <mark>{words}</mark> : words}</span>
          )
        }
        return match && covers(match) ? <mark key={at}>{words}</mark> : words
      })}
    </Tag>
  )
}
