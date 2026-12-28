import type { ReactNode } from 'react'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import { notebook } from '@/lib/notebook'

export const dynamic = 'force-dynamic'

export default async function NotebookLayout({ children }: { children: ReactNode }) {
  const { tree } = await notebook()
  return (
    <div className="notebook">
      <DocsLayout
        tree={tree}
        nav={{ title: 'Notebook', url: '/notes' }}
        tabs={false}
        themeSwitch={{ enabled: false }}
        sidebar={{ defaultOpenLevel: 2 }}
      >
        {children}
      </DocsLayout>
    </div>
  )
}
