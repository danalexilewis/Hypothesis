'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTheme } from './providers'
import { ViewTransition, useEffect, useRef, useState, type ReactNode } from 'react'
import { Commander } from './commander'
import { Book, Icon } from './icon'
import { MenuButton } from './page-bar'
import { handbookTopics } from '@/lib/handbook-topics'
import { AgentPointer } from './agent-pointer'
import { McpIndicator } from './mcp-indicator'
import { peerSharingEnabled } from '@/src/core/sharing-availability'

const navigation = [
  ['/', 'Library', 'library'],
  ['/references', 'Sources', 'book'],
  ['/notes', 'Notebook', 'note'],
  ['/todos', 'To-dos', 'check'],
  ['/searches', 'Saved searches', 'search'],
  ['/graph', 'Citation graph', 'graph'],
  ['/import', 'Import', 'folder'],
  ['/sharing', 'Sharing', 'share'],
  ['/settings', 'Settings', 'settings'],
  ['/handbook', 'Help', 'book'],
] as const

const tour = [
  [
    'Welcome to Hypothesis',
    'Your local research library brings published studies and your own notes together. No account is required.',
  ],
  [
    'Check your setup',
    'Search and PDF import need local tools. Open Help for installation and troubleshooting guidance.',
  ],
  [
    'Import published studies',
    'Use Import sources to add published, non-patient material. Each file is checked before it enters the library.',
  ],
  ['Read and collect', 'Open a study in your library to read it and save exact passages with their source.'],
  ['Make notes', 'Use Notebook for your own editable notes. Help is the separate, built-in guide to Hypothesis.'],
  [
    'Share deliberately',
    'Open Sharing and choose Send to select a paper or note. Public torrents and specific-recipient transfers start only when you choose them.',
  ],
  [
    'Find and connect',
    'Search the library from the sidebar or use Ctrl/⌘ K. Connect an agent from Help to let it search, suggest abstracts for review and show you around.',
  ],
] as const

const visibleTour = tour.filter(([title]) => peerSharingEnabled || title !== 'Share deliberately')

function Walkthrough({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState(0)
  useEffect(() => {
    const panel = dialog.current
    if (open && panel && !panel.open) {
      setStep(0)
      panel.showModal()
    }
    if (!open && panel?.open) panel.close()
  }, [open])
  return (
    <dialog
      ref={dialog}
      className="walkthrough"
      aria-labelledby="tour-title"
      aria-describedby="tour-description"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="tour-body">
        <div className="tour-top">
          <span>
            Getting started · {step + 1} / {visibleTour.length}
          </span>
          <button type="button" className="tour-dismiss" onClick={onClose}>
            Dismiss guide
          </button>
        </div>
        <h2 id="tour-title">{visibleTour[step][0]}</h2>
        <p id="tour-description">{visibleTour[step][1]}</p>
        {visibleTour[step][0] === 'Check your setup' && (
          <p>
            <Link href="/handbook#setup-and-troubleshooting" onClick={onClose}>
              Open setup and troubleshooting help
            </Link>
          </p>
        )}
        <div className="tour-progress" aria-hidden="true">
          {visibleTour.map((item, index) => (
            <span key={item[0]} className={index === step ? 'current' : ''} />
          ))}
        </div>
        <div className="tour-actions">
          {step > 0 && (
            <button type="button" className="tour-back" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button
            type="button"
            className="tour-next"
            onClick={() => (step === visibleTour.length - 1 ? onClose() : setStep(step + 1))}
          >
            {step === visibleTour.length - 1 ? 'Finish guide' : 'Next'}
          </button>
        </div>
      </div>
    </dialog>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname()
  const { theme, setTheme } = useTheme()
  const [menu, setMenu] = useState(false)
  const inHelp = path === '/handbook' || path.startsWith('/handbook/')
  const [collapsedTopic, setCollapsedTopic] = useState<string | null>(null)
  const topics = inHelp && collapsedTopic !== path
  const helpLink = useRef<HTMLAnchorElement>(null)
  const backButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    setCollapsedTopic(null)
    setMenu(false)
  }, [path])
  function showDestinations() {
    setCollapsedTopic(path)
    requestAnimationFrame(() => helpLink.current?.focus({ preventScroll: true }))
  }
  const [walkthrough, setWalkthrough] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    try {
      if (!localStorage.getItem('hypothesis-walkthrough-v1')) setWalkthrough(true)
    } catch {
      /* Storage may be unavailable. */
    }
  }, [])
  function closeTour() {
    try {
      localStorage.setItem('hypothesis-walkthrough-v1', 'complete')
    } catch {
      /* The guide remains replayable. */
    }
    setWalkthrough(false)
  }
  function search() {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))
    setMenu(false)
  }
  return (
    <>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <div className="app-shell">
        <aside
          className={'app-sidebar' + (menu ? ' is-open' : '')}
          id="app-navigation"
          aria-label="Application navigation"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            if (menu) {
              setMenu(false)
              menuButton.current?.focus()
            } else if (topics) showDestinations()
          }}
        >
          <Link href="/" className="app-brand" onClick={() => setMenu(false)}>
            <Book />
            <span>
              Hypothesis<small>Research library</small>
            </span>
          </Link>
          <button type="button" className="sidebar-search" onClick={search}>
            <Icon name="search" /> <span>Search library</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="nav-window">
            <nav aria-label="Main navigation" className="app-nav" inert={topics}>
              {navigation
                .filter(([href]) => peerSharingEnabled || href !== '/sharing')
                .map(([href, label, icon]) => {
                  const active = path === href || (href !== '/' && path.startsWith(href + '/'))
                  const help = href === '/handbook'
                  return (
                    <Link
                      key={href}
                      ref={help ? helpLink : undefined}
                      href={help && inHelp ? path : href}
                      aria-current={active ? 'page' : undefined}
                      className={[(href === '/searches' || href === '/settings') && 'nav-break', ['/searches', '/import', '/sharing', '/settings'].includes(href) && 'desk-only'].filter(Boolean).join(' ') || undefined}
                      onNavigate={(event) => {
                        if (help && inHelp) {
                          event.preventDefault()
                          setCollapsedTopic(null)
                          requestAnimationFrame(() => backButton.current?.focus({ preventScroll: true }))
                        } else {
                          if (help) setCollapsedTopic(null)
                          setMenu(false)
                        }
                      }}
                    >
                      <Icon name={icon} />
                      {label}
                      {help && <Icon name="next" size={15} />}
                    </Link>
                  )
                })}
            </nav>
            <nav aria-label="Help topics" className="app-nav topic-nav" inert={!topics}>
              <div className="topic-heading">
                <span>Help topics</span>
                <button
                  ref={backButton}
                  type="button"
                  aria-label="Back to main menu"
                  title="Back to main menu"
                  onClick={showDestinations}
                >
                  <Icon name="left" size={21} />
                </button>
              </div>
              {handbookTopics.map(([slug, title]) => {
                const href = slug === 'index' ? '/handbook' : '/handbook/' + slug
                return (
                  <Link
                    key={slug}
                    href={href}
                    aria-current={path === href ? 'page' : undefined}
                    onClick={() => setMenu(false)}
                  >
                    {title}
                  </Link>
                )
              })}
            </nav>
          </div>
          <div className="sidebar-bottom">
            <McpIndicator />
            <button
              type="button"
              onClick={() => {
                setMenu(false)
                setWalkthrough(true)
              }}
            >
              <Icon name="book" /> Getting started
            </button>
            <div className="appearance-row">
              <label htmlFor="appearance">Appearance</label>
              <select
                id="appearance"
                value={theme ?? 'system'}
                onChange={(event) => setTheme(event.target.value as 'system' | 'light' | 'dark')}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
          </div>
        </aside>
        {menu && <div className="menu-shade" onClick={() => setMenu(false)} />}
        <div
          className="app-main"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && menu) {
              setMenu(false)
              menuButton.current?.focus()
            }
          }}
        >
          <Commander />
          <MenuButton.Provider
            value={
              <button
                ref={menuButton}
                className="mobile-menu"
                type="button"
                aria-expanded={menu}
                aria-controls="app-navigation"
                aria-label={menu ? 'Close menu' : 'Menu'}
                onClick={() => {
                  setMenu(!menu)
                  if (!menu)
                    requestAnimationFrame(() =>
                      document.querySelector<HTMLElement>('.app-nav:not([inert]) [aria-current]')?.focus(),
                    )
                }}
              >
                <Icon name={menu ? 'close' : 'menu'} size={22} />
              </button>
            }
          >
            <ViewTransition update="workspace">
              <div id="content" tabIndex={-1}>
                {children}
              </div>
            </ViewTransition>
          </MenuButton.Provider>
        </div>
      </div>
      <Walkthrough open={walkthrough} onClose={closeTour} />
      <AgentPointer />
    </>
  )
}
