import Link from 'next/link'
import { todoUrl } from '@/src/core/links'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

const kinds = ['reference', 'note', 'citation', 'project'] as const

export default async function GraphPage() {
  const graph = await hypothesisClient().graph({})
  const nodes = graph.isOk() ? graph.value.nodes : []
  const edges = graph.isOk() ? graph.value.edges : []

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const neighbors = new Map<string, Set<string>>()
  for (const edge of edges) {
    for (const [id, other] of [
      [edge.from, edge.to],
      [edge.to, edge.from],
    ]) {
      if (!byId.has(other)) continue
      if (!neighbors.has(id)) neighbors.set(id, new Set())
      neighbors.get(id)!.add(other)
    }
  }
  return (
    <main className="wrap">
      <h1>Citation graph</h1>
      <p className="meta">Follow quotes and mentions between papers and notes.</p>
      <div className="graph">
        {kinds.map((kind) => {
          const column = nodes.filter((node) => node.kind === kind)
          if (kind === 'project' && !column.length) return null
          return (
            <section key={kind}>
              <h2>
                {
                  {
                    reference: 'Papers',
                    project: 'Projects',
                    note: 'Notes',
                    citation: 'Citations',
                  }[kind]
                }
              </h2>
              {column.length === 0 ? <p className="meta">None</p> : null}
              <ul>
                {column.map((node) => (
                  <li key={node.id} id={node.href?.split('#')[1]}>
                    {node.href && node.kind !== 'citation' ? <Link href={node.href}>{node.title}</Link> : node.title}
                    {node.kind === 'citation' && node.href && (
                      <Link className="action" href={todoUrl(node.href)}>
                        Add to-do
                      </Link>
                    )}
                    <div className="meta">{neighbors.get(node.id)?.size ?? 0} linked items</div>
                    {Array.from(neighbors.get(node.id) ?? [])
                      .map((id) => byId.get(id)!)
                      .map(
                        (n) =>
                          n.href && (
                            <Link className="meta" href={n.href!} key={n.id}>
                              {n.title}
                            </Link>
                          ),
                      )}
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
