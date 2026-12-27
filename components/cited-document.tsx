import Link from 'next/link'
import { sourceLink, type Quote } from './citations'

export function CitedDocument({ slug, body, quotes }: { slug: string; body: string; quotes: Quote[] }) {
  return (
    <div className="cited">
      {body.split(/(<Cite id="[^"]+"\s*\/>)/g).map((part, i) => {
        const id = /^<Cite id="([^"]+)"\s*\/>$/.exec(part)?.[1]
        if (!id) return part
        const index = quotes.findIndex((q) => q.id === id)
        if (index < 0) return <span key={i}>[Missing citation]</span>
        return (
          <Link key={i} className="citation" href={sourceLink(slug, quotes[index])}>
            [{index + 1}]
          </Link>
        )
      })}
    </div>
  )
}
