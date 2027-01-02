'use client'

import Link from 'next/link'
import { createContext, startTransition, useContext, type ReactNode } from 'react'
import { Icon } from './icon'

export const MenuButton = createContext<ReactNode>(null)

export function PageBar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header className="app-topbar">
      {useContext(MenuButton)}
      <div className="bar-context">{children}</div>
      {actions && <div className="bar-actions">{actions}</div>}
    </header>
  )
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="bar-back" href={href}>
      <Icon name="left" />
      {children}
    </Link>
  )
}

export function ViewLinks({ label, links, current }: { label: string; links: [string, string][]; current: string }) {
  return (
    <nav className="bar-views" aria-label={label}>
      {links.map(([name, href]) => (
        <Link href={href} key={href} aria-current={href === current ? 'page' : undefined}>
          {name}
        </Link>
      ))}
    </nav>
  )
}

// Switch local panels without navigating away from an unfinished form.
export function ViewSwitch({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string
  onChange: (option: string) => void
}) {
  return (
    <div className="bar-views" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => {
            startTransition(() => onChange(option))
            window.scrollTo(0, 0)
          }}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

export function NoteEditorBar({ cancel }: { cancel: string }) {
  return (
    <PageBar
      actions={
        <button type="submit" className="bar-primary" form="note-form">
          <Icon name="check" />
          Save note
        </button>
      }
    >
      <BackLink href={cancel}>Cancel</BackLink>
    </PageBar>
  )
}

export function ImportAction() {
  return (
    <Link href="/import" className="bar-primary desk-only">
      <Icon name="plus" />
      Import sources
    </Link>
  )
}

export function SectionSearch({ section }: { section: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true }))}
    >
      <Icon name="search" />
      Search {section}
    </button>
  )
}
