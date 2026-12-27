'use client'

import { RootProvider } from 'fumadocs-ui/provider/next'
import type { ReactNode } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <RootProvider
      search={{
        options: { api: `${base}/api/docs-search` },
        hotKey: [
          {
            display: '⇧K',
            key: (event) => (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'k',
          },
        ],
      }}
    >
      {children}
    </RootProvider>
  )
}
