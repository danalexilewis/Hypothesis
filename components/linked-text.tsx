import Link from 'next/link'
import Markdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'
import { citationPrefix } from '@/src/core/citations'
import { webLink } from '@/src/core/citation-types'

// Personal Markdown is data. Do not run MDX or load remote images.
const components: Components = {
  img: ({ alt }) => <span>{alt}</span>,
  a: ({ href, children }) =>
    href && /^\/(references|notes|graph|projects)\b/.test(href) ? (
      <Link href={href}>{children}</Link>
    ) : (
      <a href={href}>{children}</a>
    ),
}
for (const Tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const) {
  components[Tag] = ({ node, children }) => <Tag id={'section-' + node?.position?.start.line}>{children}</Tag>
}

// An imported draft cannot open a local note or request an attachment.
const imported: Components = {
  ...components,
  a: ({ href, children }) => href?.startsWith(citationPrefix) ? <a href={href}>{children}</a>
    : href && webLink(href) ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
}

export function LinkedText({ body, review = false }: { body: string; review?: boolean }) {
  return (
    <Markdown remarkPlugins={[gfm]} components={review ? imported : components} skipHtml={review}>
      {body}
    </Markdown>
  )
}
