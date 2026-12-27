import Link from 'next/link'

export function CitedDocument({
  slug,
  body,
  quotes,
}: {
  slug: string
  body: string
  quotes: { id: string; referenceId: string; page: number; exact: string }[]
}) {
  const parts = body.split(/(<Cite id="[^"]+"\s*\/>)/g)
  return (
    <div className="cited">
      {parts.map((part, index) => {
        const id = /^<Cite id="([^"]+)"\s*\/>$/.exec(part)?.[1]
        if (!id) return <span key={index}>{part}</span>
        const quote = quotes.find((item) => item.id === id)
        if (!quote) return <span key={index}>[missing {id}]</span>
        return (
          <Link key={index} href={`/references/${quote.referenceId}?quote=${quote.id}&project=${slug}#page-${quote.page}`}>
            [{quote.id}]
          </Link>
        )
      })}
    </div>
  )
}
