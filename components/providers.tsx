'use client'

import { RootProvider } from 'fumadocs-ui/provider/next'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function Providers({ children }: { children: ReactNode }) {
  const path = usePathname()
  const notes = path === '/notes' || path.startsWith('/notes/')
  return (
    <RootProvider
      search={{
        options: { api: base + (notes ? '/api/notebook-search' : '/api/docs-search') },
        hotKey: [
          {
            display: 'Ctrl / ⌘ ⇧ K',
            key: (event) => (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'k',
          },
        ],
      }}
    >
      {children}
    </RootProvider>
  )
}
