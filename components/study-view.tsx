import Link from 'next/link'
import { QuoteSaver } from './quote-saver'
import { Icon } from './icon'
import { studyPages } from './passages'

export function StudyView({
  id,
  title,
  body,
  quote,
  projects,
  method,
  query,
  project,
  updatedAt,
}: {
  id: string
  title: string
  body: string
  quote: { page: number; exact: string } | null
  projects: { slug: string; title: string }[]
  method: string
  query?: string
  project?: string
  updatedAt?: string
}) {
  const pages = studyPages(body)
  const lead = body.split(/^## Page \d+/m)[0].trim()
  const missed = quote && !pages.some((p) => p.number === quote.page && p.text.includes(quote.exact))
  const back = project ? '/projects/' + project : query ? '/?q=' + encodeURIComponent(query) : '/'
  return (
    <article>
      <div className="between trail">
        <Link href={back}>
          <Icon name="left" />
          {project ? 'Back to draft' : query ? 'Back to results' : 'Library'}
        </Link>
        <Link href={'/pdfs/' + id} target="_blank" rel="noopener noreferrer">
          Open PDF <Icon name="external" />
        </Link>
      </div>
      <h1>{title}</h1>
      {lead && (
        <details className="provenance">
          <summary>Source details</summary>
          {lead.replace(/^>\s?/, '')}
        </details>
      )}
      {method === 'transcription' && (
        <p className="banner">This scan was transcribed. Check the original PDF before citing.</p>
      )}
      {missed && (
        <p className="banner" role="alert">
          The saved quote no longer matches page {quote.page}. Stored text: {quote.exact}
        </p>
      )}
      <QuoteSaver
        referenceId={id}
        updatedAt={updatedAt}
        projects={projects}
        source={quote && !missed ? quote.page : null}
        project={project}
      >
        {pages.map((page) => {
          const exact = page.number === quote?.page ? quote.exact : null
          const start = exact ? page.text.indexOf(exact) : -1
          return (
            <section className="page-block" key={page.number} data-page={page.number} id={'page-' + page.number}>
              <h2>
                Page {page.number} of {pages.length}
              </h2>
              {Array.from(page.text.matchAll(/[^\n]+(?:\n[^\n]+)*/g), (block) => {
                const raw = block[0]
                if (raw === '<!-- furniture -->') return null
                const image = /^!\[\]\((figures\/p\d+-\d+\.png)\)$/.exec(raw)
                if (image)
                  return (
                    <img
                      key={block.index}
                      loading="lazy"
                      src={(process.env.NEXT_PUBLIC_BASE_PATH ?? '') + '/figures/' + id + '/' + image[1].slice(8)}
                      alt="Study figure"
                    />
                  )
                const Tag = raw.startsWith('|') ? 'pre' : raw.startsWith('### ') ? 'h3' : 'p'
                const offset = Tag === 'h3' ? 4 : 0
                const text = raw.slice(offset)
                const index = exact
                  ? start - block.index - offset
                  : query
                    ? text.toLowerCase().indexOf(query.toLowerCase())
                    : -1
                const end = index + (exact || query || '').length
                const from = Math.max(0, index)
                const highlight = (exact ? start >= 0 : index >= 0) && end > from && from < text.length
                return (
                  <Tag key={block.index}>
                    {highlight ? (
                      <>
                        {text.slice(0, from)}
                        <mark>{text.slice(from, end)}</mark>
                        {text.slice(end)}
                      </>
                    ) : (
                      text
                    )}
                  </Tag>
                )
              })}
            </section>
          )
        })}
      </QuoteSaver>
    </article>
  )
}
