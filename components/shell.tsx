import Link from 'next/link'
import type { ReactNode } from 'react'
import { Commander } from './commander'

const links = [
  ['Search', '/'],
  ['Handbook', '/handbook'],
  ['References', '/references'],
  ['Projects', '/projects'],
  ['Notes', '/notes'],
  ['Graph', '/graph'],
  ['Import', '/import'],
]

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="lewis-top">
        <Link href="/">
          <strong>Lewis</strong>
        </Link>
        <nav>
          {links.map(([label, href]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <Commander />
      {children}
    </>
  )
}
