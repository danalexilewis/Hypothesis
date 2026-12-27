import Link from 'next/link'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

const kinds = ['reference', 'project', 'note', 'handbook', 'citation'] as const

export default async function GraphPage() {
  const graph = await hypothesisClient().graph({})
  const nodes = graph.isOk() ? graph.value.nodes : []
  const edges = graph.isOk() ? graph.value.edges : []

  return (
    <main className="hypothesis-main">
      <h1>Graph</h1>
      <p className="hypothesis-meta">
        {nodes.length} nodes · {edges.length} edges. Columns stay in title order.
      </p>
      <div className="graph">
        {kinds.map((kind) => {
          const column = nodes.filter((node) => node.kind === kind)
          return (
            <section key={kind}>
              <h2>{kind}</h2>
              {column.length === 0 ? <p className="hypothesis-meta">None</p> : null}
              <ul>
                {column.map((node) => (
                  <li key={node.id}>
                    {node.href ? <Link href={node.href}>{node.title}</Link> : node.title}
                    <div className="hypothesis-meta">
                      {edges.filter((edge) => edge.from === node.id || edge.to === node.id).length} links
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </main>
  )
}
