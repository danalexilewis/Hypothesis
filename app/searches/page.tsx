import { PageBar, BackLink } from '@/components/page-bar'
import { SearchManager } from '@/components/search-manager'
import { hypothesisRoot } from '@/src/core/paths'
import { readLatestRun, readRegistry } from '@/src/core/watch'

export const dynamic = 'force-dynamic'

export default async function SearchesPage() {
  const root = hypothesisRoot()
  let message = ''
  let registry: Awaited<ReturnType<typeof readRegistry>> | null = null
  try {
    registry = await readRegistry(root)
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  const latest = await readLatestRun(root).catch(() => null)
  return registry ? (
    <SearchManager key={JSON.stringify(registry)} initial={registry} latest={latest} />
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
