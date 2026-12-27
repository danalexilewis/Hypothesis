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
  function link(href: string, label: string) {
    const active = path === href || path.startsWith(href + '/') || (href === '/' && path.startsWith('/references'))
    return (
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        onClick={() => {
          if (more.current) more.current.open = false
        }}
      >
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
            {link('/', 'Library')}
            {link('/projects', 'Projects')}
            {link('/notes', 'Notes')}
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
                More <Icon name="down" size={14} />
              </summary>
              <div>
                {link('/graph', 'Citation graph')}
                {link('/handbook', 'Handbook')}
                {link('/import', 'Import history')}
              </div>
            </details>
          </nav>
          <Link className="secondary" href="/import">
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
