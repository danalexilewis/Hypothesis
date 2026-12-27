import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/layouts/docs/page'
import { notFound } from 'next/navigation'
import { getMDXComponents } from '@/mdx-components'
import { handbookSource } from '@/lib/source'

export default async function Page({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const page = handbookSource.getPage(slug)
  if (!page) notFound()
  const loaded = await page.data.load()
  const MDX = loaded.body

  return (
    <DocsPage toc={loaded.toc}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDX components={getMDXComponents()} />
      </DocsBody>
    </DocsPage>
  )
}

export function generateStaticParams() {
  return handbookSource.generateParams()
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params
  const page = handbookSource.getPage(slug)
  if (!page) return {}
  return { title: `${page.data.title} — Hypothesis` }
}
