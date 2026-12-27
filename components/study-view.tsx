import Link from 'next/link'
import { QuoteSaver } from './quote-saver'

export function StudyView({
  id,
  title,
  body,
  quote,
  projects,
  method,
}: {
  id: string
  title: string
  body: string
  quote: { page: number; exact: string } | null
  projects: { slug: string; title: string }[]
  method?: string
}) {
  const chunks = body.split(/\n(?=## Page \d+)/)
  const lead = chunks[0]?.startsWith('## Page') ? null : chunks[0]
  const pages = (lead ? chunks.slice(1) : chunks).map((chunk) => {
    const number = Number(/^## Page (\d+)/.exec(chunk)?.[1] ?? '0')
    const text = chunk.replace(/^## Page \d+\n+/, '').trim()
    return { number, text }
  })
  const missed = quote != null && !pages.some((page) => page.number === quote.page && page.text.includes(quote.exact))

  return (
    <article>
      <h1>{title}</h1>
      <p>
        <Link href={`/pdfs/${id}`}>Open the PDF</Link>
      </p>
      {lead ? <blockquote className="banner">{lead.replace(/^>\s?/, '')}</blockquote> : null}
      {method === 'transcription' ? (
        <p className="banner">This page is a transcription of a scan. It is not the publisher’s text.</p>
      ) : null}
      {quote && missed ? (
        <p className="banner">
          This quote is not on page {quote.page} of the current file. It was not highlighted. Stored text: {quote.exact}
        </p>
      ) : null}
      {pages.map((page) => (
        <section className="page-block" id={`page-${page.number}`} key={page.number}>
          <h2>Page {page.number}</h2>
          {page.text.split(/\n\n+/).map((paragraph, index) => (
            <Block
              key={index}
              id={id}
              paragraph={paragraph}
              exact={quote && page.number === quote.page ? quote.exact : null}
            />
          ))}
        </section>
      ))}
      <QuoteSaver referenceId={id} pages={pages} projects={projects} />
    </article>
  )
}

function Block({ id, paragraph, exact }: { id: string; paragraph: string; exact: string | null }) {
  const trimmed = paragraph.trim()
  if (!trimmed || trimmed === '<!-- furniture -->') return null
  const image = /^!\[\]\((figures\/p\d+-\d+\.png)\)$/.exec(trimmed)
  if (image) {
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
    const file = image[1].replace(/^figures\//, '')
    return <img className="study-figure" src={`${base}/figures/${id}/${file}`} alt="" />
  }
  if (trimmed.startsWith('|')) {
    return (
      <pre className="study-table">
        <Highlighted text={trimmed} exact={exact} />
      </pre>
    )
  }
  if (trimmed.startsWith('### ')) {
    return (
      <h3>
        <Highlighted text={trimmed.slice(4)} exact={exact} />
      </h3>
    )
  }
  return (
    <p>
      <Highlighted text={trimmed} exact={exact} />
    </p>
  )
}

function Highlighted({ text, exact }: { text: string; exact: string | null }) {
  if (!exact) return text
  const index = text.indexOf(exact)
  if (index < 0) return text
  return (
    <>
      {text.slice(0, index)}
      <mark>{exact}</mark>
      {text.slice(index + exact.length)}
    </>
  )
}
