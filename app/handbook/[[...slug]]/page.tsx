import { PageBar, SectionSearch } from '@/components/page-bar'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { isValidElement, type ReactNode } from 'react'
import { handbookPage, handbookSlugs } from '@/lib/source'

function headingText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(headingText).join('')
  if (isValidElement<{ children?: ReactNode }>(children)) return headingText(children.props.children)
  return ''
}

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const page = await handbookPage((await params).slug)
  if (!page) notFound()
  const related: Record<string, [string, string]> = {
    index: ['/', 'Open library'],
    assembly: ['/import', 'Import sources'],
    sharing: ['/sharing', 'Open sharing'],
    projects: ['/projects', 'View projects'],
    agents: ['/settings', 'Settings'],
    architecture: ['/references', 'Browse sources'],
  }
  const [href, label] = related[page.slug]
  return (
    <>
      <PageBar actions={<Link href={href}>{label}</Link>}>
        <SectionSearch section="Help" />
      </PageBar>
      <main className="wrap narrow">
        <article className="handbook-article">
          <h1>{page.title}</h1>
          <p className="page-description">{page.description}</p>
          <div className="prose">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children, ...props }) =>
                  href?.startsWith('/') ? (
                    <Link href={href}>{children}</Link>
                  ) : (
                    <a href={href} {...props}>
                      {children}
                    </a>
                  ),
                h2: ({ children, node: _node, ...props }) => (
                  <h2
                    {...props}
                    id={headingText(children)
                      .toLowerCase()
                      .replace(/[^\p{L}\p{N}]+/gu, '-')
                      .replace(/^-|-$/g, '')}
                  >
                    {children}
                  </h2>
                ),
              }}
            >
              {page.body}
            </ReactMarkdown>
          </div>
        </article>
      </main>
    </>
  )
}

export function generateStaticParams() {
  return handbookSlugs.map((slug) => ({ slug: slug === 'index' ? [] : [slug] }))
}
export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  const page = await handbookPage((await params).slug)
  return page ? { title: `${page.title} — Hypothesis` } : {}
}
