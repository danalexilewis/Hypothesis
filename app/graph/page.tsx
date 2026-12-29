import { PageBar, ViewLinks } from '@/components/page-bar'
import Link from 'next/link'
import { todoUrl } from '@/src/core/links'
import { hypothesisClient } from '@/src/client'

export const dynamic = 'force-dynamic'

const kinds = ['reference', 'note', 'citation'] as const

export default async function GraphPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const linked = (await searchParams).view === 'linked'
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
  const visible = nodes.filter((node) => !linked || neighbors.has(node.id))
  return (
    <>
      <PageBar actions={<Link href="/handbook#keep-a-passage">How to link</Link>}>
        <ViewLinks
          label="Graph views"
          links={[
            ['All', '/graph'],
            ['Linked only', '/graph?view=linked'],
          ]}
          current={linked ? '/graph?view=linked' : '/graph'}
        />
      </PageBar>
      <main className="wrap">
        <h1>Citation graph</h1>
        {graph.isErr() ? (
          <p role="alert">Could not load the graph. Reload to try again.</p>
        ) : (
          <p className="page-description">
            Follow quotes and mentions between <Link href="/references">sources</Link> and{' '}
            <Link href="/notes">notes</Link>.
          </p>
        )}
        {graph.isOk() && !visible.length && (
          <section className="margin-note">
            <h2>{linked ? 'No connections yet' : 'Start a citation trail'}</h2>
            <p>Save a passage from a paper or type @ in a note to link it to another item.</p>
            <Link className="action" href="/notes?new=1">
              New note
            </Link>
          </section>
        )}
        {visible.length > 0 && (
          <div className="graph">
            {kinds.map((kind) => {
              const column = visible.filter((node) => node.kind === kind)
              if (!column.length) return null
              return (
                <section key={kind}>
                  <h2>
                    {
                      {
                        reference: 'Papers',
                        note: 'Notes',
                        citation: 'Citations',
                      }[kind]
                    }
                  </h2>
                  <ul>
                    {column.map((node) => (
                      <li key={node.id} id={node.href?.split('#')[1]}>
                        {node.href && node.kind !== 'citation' ? (
                          <Link href={node.href}>{node.title}</Link>
                        ) : (
                          node.title
                        )}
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
        )}
      </main>
    </>
  )
}
