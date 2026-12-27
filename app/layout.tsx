import type { ReactNode } from 'react'
import { Providers } from '@/components/providers'
import { Shell } from '@/components/shell'
import './globals.css'

export const metadata = {
  title: 'Lewis',
  description: 'David Lewis — endocrinology research library',
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  )
}
