import { PageBar, BackLink } from '@/components/page-bar'
import { SearchManager } from '@/components/search-manager'
import { hypothesisRoot } from '@/src/core/paths'
import { clinicalFindings } from '@/src/core/gate'
import { readLatestRun, readRegistry, decodeForGate, type Search } from '@/src/core/watch'

export const dynamic = 'force-dynamic'

export default async function SearchesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; providers?: string }>
}) {
  const { q, providers } = await searchParams
  const root = hypothesisRoot()
  let message = ''
  let registry: Awaited<ReturnType<typeof readRegistry>> | null = null
  try {
    registry = await readRegistry(root)
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  const latest = await readLatestRun(root).catch(() => null)
  const drafts: Search[] = []
  if (
    registry &&
    typeof q === 'string' &&
    q.trim() &&
    q.length <= 1000 &&
    !clinicalFindings(decodeForGate(q)).length &&
    typeof providers === 'string'
  ) {
    for (const kind of new Set(providers.split(','))) {
      if (kind !== 'pubmed' && kind !== 'europepmc') continue
      if (registry.searches.some((search) => search.kind === kind && search.query === q)) continue
      const name = q
        .toLowerCase()
        .slice(0, 42)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      const base = name ? kind + '-' + name : kind
      let id = base
      for (let i = 2; registry.searches.some((search) => search.id === id); i++) id = base + '-' + i
      const common = { id, query: q, retmax: 25, enabled: true }
      drafts.push(kind === 'pubmed' ? { ...common, kind, reldate: 8 } : { ...common, kind })
    }
  }
  return registry ? (
    <SearchManager
      key={JSON.stringify([registry, drafts])}
      initial={{ ...registry, searches: [...drafts, ...registry.searches] }}
      draftCount={drafts.length}
      latest={latest}
    />
  ) : (
    <>
      <PageBar>
        <BackLink href="/?view=findings">Findings</BackLink>
      </PageBar>
      <main className="wrap narrow">
        <h1>Saved searches</h1>
        <p className="banner" role="alert">
          {message}
        </p>
      </main>
    </>
  )
}
