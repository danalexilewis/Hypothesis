import type { ReactNode } from 'react'
import { Providers } from '@/components/providers'
import { Shell } from '@/components/shell'
import './globals.css'
import './reading.css'
import './evidence.css'

export const metadata = {
  title: 'Hypothesis',
  description: 'Local research library for published studies',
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
