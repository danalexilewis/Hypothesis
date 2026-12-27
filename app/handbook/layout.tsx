import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import type { ReactNode } from 'react'
import { handbookSource } from '@/lib/source'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <DocsLayout tree={handbookSource.pageTree} nav={{ title: 'Handbook' }}>
      {children}
    </DocsLayout>
  )
}
