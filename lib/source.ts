import { loader } from 'fumadocs-core/source'
import { defineDocs } from 'fumadocs-mdx/macro'

const handbook = defineDocs({
  dir: 'content/handbook',
})

export const handbookSource = loader({
  baseUrl: '/handbook',
  source: handbook.toFumadocsSource(),
})
