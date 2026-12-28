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
  return (
    <main className="wrap narrow">
      <h1>Searches</h1>
      <p>The list runs on the schedule below. A finished run is staged as a source of records. It is not part of the library until a PDF is imported.</p>
      {message ? <p className="banner">{message}</p> : null}
      {registry ? <SearchManager key={JSON.stringify(registry)} initial={registry} latest={latest} /> : null}
    </main>
  )
}
