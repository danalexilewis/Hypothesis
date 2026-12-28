import Link from 'next/link'
import Markdown, { type Components } from 'react-markdown'
import gfm from 'remark-gfm'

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

export function LinkedText({ body }: { body: string }) {
  return (
    <Markdown remarkPlugins={[gfm]} components={components}>
      {body}
    </Markdown>
  )
}
