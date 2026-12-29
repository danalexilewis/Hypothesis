import { useEffect, useRef, useState, type RefObject } from 'react'

type ReadingPlace = { block?: HTMLElement; top: number; scroll: number }

function remember(reading: HTMLElement): ReadingPlace {
  const blocks = [...reading.querySelectorAll<HTMLElement>('[data-offset]')]
  const tools = reading.closest('.study-reader')?.querySelector('.reading-tools')
  const top = tools?.getBoundingClientRect().bottom ?? 0
  const block = blocks.find(item => item.getBoundingClientRect().bottom > top)
  return { block, top: block?.getBoundingClientRect().top ?? 0, scroll: window.scrollY }
}

function restore(place: ReadingPlace) {
  requestAnimationFrame(() => {
    if (place.block?.isConnected) {
      place.block.focus({ preventScroll: true })
      window.scrollBy(0, place.block.getBoundingClientRect().top - place.top)
    } else window.scrollTo(0, place.scroll)
  })
}

export function useReadingNavigation(
  reading: RefObject<HTMLDivElement | null>, referenceId: string, updatedAt?: string, quotePage?: number,
) {
  const [origin, setOrigin] = useState<ReadingPlace>()
  const beforeList = useRef<ReadingPlace | null>(null)

  function openList() {
    if (!beforeList.current) beforeList.current = remember(reading.current!)
  }
  function closeList() {
    if (beforeList.current) restore(beforeList.current)
    beforeList.current = null
  }
  function jump(key: string) {
    if (!origin) setOrigin(beforeList.current ?? remember(reading.current!))
    beforeList.current = null
    requestAnimationFrame(() => {
      const mark = reading.current?.querySelector<HTMLElement>('[data-keys~="' + key + '"]')
      mark?.scrollIntoView({ block: 'center' })
      mark?.focus({ preventScroll: true })
    })
  }
  function goBack() {
    if (origin) restore(origin)
    beforeList.current = null
    setOrigin(undefined)
  }

  useEffect(() => {
    const article = reading.current!
    const pages = [...article.querySelectorAll<HTMLElement>('[data-page]')]
    const mark = article.querySelector('.annotation[data-selected=true]') ??
      (quotePage || !window.location.hash ? article.querySelector('mark') : null)
    mark?.scrollIntoView({ block: 'center' })
    let last = 0
    function track() {
      if (!article.getClientRects().length) return
      const current =
        window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
          ? pages.at(-1)
          : (pages.find(page => page.getBoundingClientRect().bottom > window.innerHeight * 0.32) ?? pages.at(-1))
      const page = Number(current?.dataset.page)
      if (!page || page === last) return
      last = page
      try {
        localStorage.setItem('hypothesis.reading', JSON.stringify({ id: referenceId, page, total: pages.length, updatedAt }))
      } catch {
        /* Optional on private browsers. */
      }
    }
    track()
    window.addEventListener('scroll', track, { passive: true })
    return () => window.removeEventListener('scroll', track)
  }, [reading, referenceId, updatedAt, quotePage])
  return { origin, openList, closeList, jump, goBack }
}
