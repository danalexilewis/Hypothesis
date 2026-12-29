import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Page, Selection } from '@/src/core/reading'
import { selectedPassage } from './reading-text'

type Menu = { x: number; y: number; keyboard: boolean; passage: Selection; scrollY: number; scrollX: number }

export function ReadingSelection({ reading, pages, busy, onSelect, onHighlight, onError }: {
  reading: RefObject<HTMLDivElement | null>
  pages: Page[]
  busy: boolean
  onSelect: (passage: Selection | null) => void
  onHighlight: (passage: Selection) => void
  onError: (message: string) => void
}) {
  const [menu, setMenu] = useState<Menu>()
  const popup = useRef<HTMLDivElement>(null)
  const callbacks = useRef({ onSelect, onHighlight, onError })
  callbacks.current = { onSelect, onHighlight, onError }

  useEffect(() => {
    const element = reading.current!
    function current() {
      const selection = window.getSelection()
      if (busy || !selection?.rangeCount || selection.isCollapsed || !element.contains(selection.anchorNode)) return
      const range = selection.getRangeAt(0)
      const owner = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
      if (!owner?.closest('[data-offset]')) return
      const passage = selectedPassage(element, pages)
      return { passage, range }
    }
    function capture() {
      const item = current()
      if (!item) return
      callbacks.current.onSelect(item.passage)
      if (!item.passage) callbacks.current.onError('Select the exact words within one page or section of text.')
    }
    function open(event: MouseEvent | KeyboardEvent, keyboard: boolean) {
      const item = current()
      if (!item?.passage) return
      const rects = [...item.range.getClientRects()]
      const rect = rects[0]
      if (!rect) return
      const pointer = event instanceof MouseEvent && !keyboard ? event : null
      if (pointer && !rects.some(r => pointer.clientX >= r.left && pointer.clientX <= r.right &&
        pointer.clientY >= r.top && pointer.clientY <= r.bottom)) return
      event.preventDefault()
      callbacks.current.onSelect(item.passage)
      const x = pointer?.clientX ?? rect.left
      const y = pointer?.clientY ?? rect.top
      setMenu({ x: Math.max(8, Math.min(x - 36, window.innerWidth - 232)),
        y: y > 76 ? y - 62 : y + 20, keyboard, passage: item.passage,
        scrollX: window.scrollX, scrollY: window.scrollY })
    }
    function context(event: MouseEvent) {
      open(event, event.clientX === 0 && event.clientY === 0)
    }
    function key(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing ||
          (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable=true]'))) return
      if (event.key === 'Escape') {
        setMenu(undefined)
      } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        open(event, true)
      } else if (event.code === 'KeyH' && event.altKey && !event.metaKey && !event.ctrlKey) {
        const item = current()
        if (!item?.passage) return
        event.preventDefault()
        setMenu(undefined)
        callbacks.current.onHighlight(item.passage)
      }
    }
    function dismiss(event: Event) {
      if (!(event.target instanceof Node) || !popup.current?.contains(event.target)) setMenu(undefined)
    }
    function scrolled(event: Event) {
      // Scroll events from bringing the selection into view can arrive
      // after contextmenu. Only dismiss when the text actually moved.
      if (event.target !== document && event.target !== window) {
        if (event.target instanceof Node && element.contains(event.target)) dismiss(event)
        return
      }
      setMenu(open => open && open.scrollX === window.scrollX && open.scrollY === window.scrollY ? open : undefined)
    }
    document.addEventListener('selectionchange', capture)
    element.addEventListener('contextmenu', context)
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', dismiss)
    window.addEventListener('scroll', scrolled, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('selectionchange', capture)
      element.removeEventListener('contextmenu', context)
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('scroll', scrolled, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [busy, pages, reading])

  useEffect(() => {
    if (menu?.keyboard) popup.current?.querySelector('button')?.focus({ preventScroll: true })
  }, [menu])
  if (!menu) return null

  return (
    <div ref={popup} role="menu" className="passage-menu" aria-label="Selected passage"
      style={{ left: menu.x, top: menu.y }}
      onMouseDown={event => event.preventDefault()}
      onKeyDown={event => {
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        if (event.key.startsWith('Arrow')) {
          event.preventDefault()
          buttons.find(button => button !== document.activeElement)?.focus()
        } else if (event.key === 'Escape' || event.key === 'Tab') {
          setMenu(undefined)
          reading.current?.focus({ preventScroll: true })
        }
      }}
    >
      <button type="button" role="menuitem" onClick={async () => {
        setMenu(undefined)
        try {
          await navigator.clipboard.writeText(menu.passage.exact)
        } catch {
          onError('Copy was unavailable. Use your usual copy shortcut with the words selected.')
        }
      }}>Copy</button>
      <button type="button" role="menuitem" aria-keyshortcuts="Alt+H" onClick={() => {
        setMenu(undefined)
        onHighlight(menu.passage)
      }}>Highlight <kbd>Alt H</kbd></button>
    </div>
  )
}
