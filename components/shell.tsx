'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, type ReactNode } from 'react'
import { Commander } from './commander'
import { Book, Icon } from './icon'

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname()
  const more = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    function close(e: Event) {
      if (more.current && !more.current.contains(e.target as Node)) more.current.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
    }
  }, [])
  function link(href: string, label: string, icon: Parameters<typeof Icon>[0]['name']) {
    const active =
      path === href ||
      (href === '/' && path.startsWith('/references')) ||
      (href === '/handbook'
        ? path.startsWith('/handbook/') && path !== '/handbook/agents'
        : path.startsWith(href + '/'))
    return (
      <Link
        href={href}
        aria-current={active && href !== '/import' ? 'page' : undefined}
        onClick={() => {
          if (more.current) more.current.open = false
        }}
      >
        <Icon name={icon} />
        {label}
      </Link>
    )
  }
  return (
    <>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <header className="mast">
        <div className="wrap">
          <Link href="/" className="brand">
            <Book />
            Hypothesis
          </Link>
          <nav aria-label="Main">
            {link('/', 'Library', 'library')}
            {link('/notes', 'Notebook', 'note')}
            {link('/todos', 'To-dos', 'check')}
            <details
              ref={more}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.open = false
                  e.currentTarget.querySelector('summary')?.focus()
                }
              }}
            >
              <summary>
                <Icon name="menu" /> Menu <Icon name="down" size={14} />
              </summary>
              <div>
                {link('/searches', 'Searches', 'search')}
                {link('/projects', 'Project drafts', 'folder')}
                {link('/graph', 'Citation graph', 'graph')}
                {link('/handbook', 'Help', 'book')}
                {link('/import', 'Import history', 'history')}
                {link('/handbook/agents', 'Connect an agent', 'external')}
              </div>
            </details>
          </nav>
          <Link className="secondary" href="/import" aria-current={path === '/import' ? 'page' : undefined}>
            <Icon name="plus" />
            Import PDFs
          </Link>
        </div>
      </header>
      <Commander />
      <div id="content" tabIndex={-1}>
        {children}
      </div>
    </>
  )
}
