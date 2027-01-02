'use client'

import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { describe, find, front, isTyped, nameOf, pointerLayer } from './pointer-screen'
import styles from './agent-pointer.module.css'

type Ask = { do: 'say' | 'point' | 'ask' | 'open'; name?: string; within?: string; say?: string }
type Handler = (name: string, input: Ask) => Promise<unknown>
type Desktop = { onPointer?: (handler: Handler) => void }
type Spot = { x: number; y: number; width: number; height: number }

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
// An agent's request usually expires after a minute.
const patience = 40_000
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

// A second pointer that an agent can use to teach. It points, speaks and follows
// links between pages. It has no way to press a button or type, so every change
// to the library still takes a real press from the person.
export function AgentPointer() {
  const router = useRouter()
  const path = usePathname()
  const [host, setHost] = useState<HTMLElement>()
  const [asking, setAsking] = useState(false)
  const [on, setOn] = useState(false)
  const [words, setWords] = useState('')
  const [turn, setTurn] = useState(false)
  const [spot, setSpot] = useState<Spot>()
  const target = useRef<HTMLElement>(null)
  const allowed = useRef(false)
  const answer = useRef<((yes: boolean) => void) | null>(null)
  const run = useRef(0)
  const typed = useRef(false)
  const pathRef = useRef(path)

  useEffect(() => {
    pathRef.current = path
    typed.current = false
  }, [path])

  function putAway() {
    run.current += 1
    target.current = null
    setOn(false)
    setTurn(false)
    setWords('')
    setSpot(undefined)
  }

  function decide(yes: boolean) {
    allowed.current = yes
    setAsking(false)
    answer.current?.(yes)
    answer.current = null
    if (!yes) putAway()
  }

  useEffect(() => {
    const bridge = (window as unknown as { hypothesisDesktop?: Desktop }).hypothesisDesktop
    if (!bridge?.onPointer) return
    const layer = document.createElement('div')
    layer.className = `${pointerLayer} ${styles.layer}`
    layer.popover = 'manual'
    setHost(layer)

    // Leaving a page could discard words that have not been saved.
    const input = (event: Event) => {
      if (event.isTrusted) typed.current = true
    }
    document.addEventListener('input', input, true)

    function letIn() {
      if (allowed.current) return Promise.resolve(true)
      setAsking(true)
      return new Promise<boolean | null>((done) => {
        answer.current?.(false)
        answer.current = done
        // The question stays up. The agent is told to try again.
        setTimeout(() => done(null), patience)
      })
    }

    // Waits for the person to press the thing, or to finish filling it in.
    async function theirTurn(element: HTMLElement, mine: number) {
      let last = 0
      let done = false
      const typing = isTyped(element)
      const same = (event: Event) => {
        const pressed = event.target
        if (!event.isTrusted || !(pressed instanceof Node)) return false
        // React may draw the control again while we wait.
        return element.contains(pressed) ||
          (!element.isConnected && pressed instanceof Element && find(nameOf(element))?.contains(pressed) === true)
      }
      const press = (event: Event) => { if (same(event)) done = true }
      const type = (event: Event) => { if (same(event)) last = Date.now() }
      const names = typing ? [['input', type], ['change', press]] as const
        : element instanceof HTMLSelectElement ? [['change', press]] as const : [['click', press]] as const
      for (const [name, listener] of names) document.addEventListener(name, listener, true)
      setTurn(true)
      try {
        for (const end = Date.now() + patience; Date.now() < end && mine === run.current; ) {
          if (done || (last && Date.now() - last > 1500)) return true
          await wait(50)
        }
        return false
      } finally {
        for (const [name, listener] of names) document.removeEventListener(name, listener, true)
        if (mine === run.current) setTurn(false)
      }
    }

    const look = () => describe(pathRef.current)
    const stopped = { done: false, note: 'The person stopped the pointer, or a newer request replaced this one.' }

    async function use(ask: Ask) {
      const mine = ++run.current
      setOn(true)
      setTurn(false)
      setWords(ask.say ?? '')
      if (ask.do === 'say') {
        target.current = null
        return { done: true }
      }
      let element = find(ask.name!, ask.within)
      // A page that was just opened may still be drawing.
      for (let tries = 0; !element && tries < 20; tries += 1) {
        await wait(100)
        if (mine !== run.current) return stopped
        element = find(ask.name!, ask.within)
      }
      if (!element) {
        putAway()
        throw Error(`There is no “${ask.name}” on this page. Look at the screen again.`)
      }
      target.current = element
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      await wait(750)
      if (mine !== run.current) return stopped
      if (ask.do === 'point') return { done: true }

      const href = ask.do === 'open' ? pageOf(element) : null
      if (href !== null && !typed.current) {
        const before = location.href
        if (new URL(base + href, before).href === before) return { done: true, now: look() }
        router.push(href)
        for (let tries = 0; location.href === before && tries < 100; tries += 1) await wait(100)
        if (mine !== run.current) return stopped
        await wait(300)
        target.current = null
        return { done: location.href !== before, now: look() }
      }
      if (!ask.say) setWords(isTyped(element) ? 'Your turn. Fill this in.' : `Your turn. Press “${nameOf(element).slice(0, 60)}”.`)
      const pressed = await theirTurn(element, mine)
      if (mine !== run.current) return stopped
      if (!pressed) return { done: false, note: 'They have not done it yet. Talk to them, then ask again.' }
      await wait(400)
      return { done: true, note: 'The person did it.', now: look() }
    }

    bridge.onPointer(async (name, input) => {
      if (name === 'putPointerAway') {
        putAway()
        return { done: true }
      }
      const yes = await letIn()
      if (yes === null) return { done: false, note: 'Hypothesis is asking the person to let you in. Ask them to choose “Allow pointer”, then try again.' }
      if (!yes) return { done: false, note: 'The person said no. Do not ask again unless they want the pointer.' }
      return name === 'lookAtScreen' ? look() : use(input)
    })
    return () => {
      document.removeEventListener('input', input, true)
      layer.remove()
    }
    // One handler serves the window for as long as it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shown = on || asking
  useEffect(() => {
    if (!host || !shown) return
    function follow() {
      // A modal dialog blocks everything outside it, so the layer moves inside.
      const home = front()
      if (host!.parentElement !== home) home.append(host!)
      if (!host!.matches(':popover-open')) host!.showPopover()
      const box = target.current?.isConnected ? target.current.getBoundingClientRect() : null
      setSpot((old) =>
        !box ? undefined
          : old && old.x === box.x && old.y === box.y && old.width === box.width && old.height === box.height ? old
            : { x: box.x, y: box.y, width: box.width, height: box.height })
    }
    follow()
    const timer = setInterval(follow, 100)
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !event.isTrusted) return
      event.preventDefault()
      event.stopPropagation()
      decide(false)
    }
    window.addEventListener('keydown', escape, true)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', escape, true)
      host.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host, shown])

  if (!host || !shown) return null
  const x = spot ? spot.x + Math.min(spot.width / 2, 120) : window.innerWidth / 2
  const y = spot ? spot.y + spot.height / 2 : window.innerHeight / 2
  const sides = `${x > window.innerWidth - 340 ? styles.left : ''} ${y > window.innerHeight - 200 ? styles.above : ''}`
  return createPortal(
    <>
      {on && (
        <>
          {spot && (
            <div
              className={styles.ring}
              data-turn={turn}
              style={{ transform: `translate(${spot.x - 5}px, ${spot.y - 5}px)`, width: spot.width + 10, height: spot.height + 10 }}
            />
          )}
          <div className={styles.tip} style={{ transform: `translate(${x}px, ${y}px)` }}>
            <svg viewBox="0 0 24 28" aria-hidden="true">
              <path d="M2 2v20l5.5-5 3.6 8.6 4-1.7-3.5-8.4H19z" />
            </svg>
            {words && <p className={`${styles.bubble} ${sides}`} data-turn={turn} role="status">{words}</p>}
          </div>
        </>
      )}
      {asking ? (
        <div className={styles.panel} role="dialog" aria-labelledby="pointer-question" aria-describedby="pointer-detail">
          <strong id="pointer-question">Let your agent show you around?</strong>
          <p id="pointer-detail">
            It gets a pointer in this window and can open pages. It sees the names of buttons, links and fields, which can
            include paper and note titles. It can’t press buttons or type.
          </p>
          <div>
            <button type="button" className={styles.primary} onClick={(event) => event.nativeEvent.isTrusted && decide(true)}>
              Allow pointer
            </button>
            <button type="button" onClick={() => decide(false)}>Not now</button>
          </div>
        </div>
      ) : (
        <div className={`${styles.panel} ${styles.bar} ${spot && spot.y + spot.height > window.innerHeight - 160 ? styles.top : ''}`}>
          <span>Your agent is pointing</span>
          <button type="button" onClick={() => decide(false)}>Stop</button>
        </div>
      )}
    </>,
    host,
  )
}

// A page of this app that the router can show. Files and outside links are for the person.
function pageOf(element: HTMLElement): string | null {
  const link = element.closest('a')
  if (!link || link.target || link.hasAttribute('download')) return null
  const url = new URL(link.href)
  if (url.origin !== location.origin || !(url.pathname + '/').startsWith(base + '/')) return null
  const page = url.pathname.slice(base.length) || '/'
  if (/^\/(api|pdfs|source-files|figures)\//.test(page)) return null
  return page + url.search + url.hash
}
