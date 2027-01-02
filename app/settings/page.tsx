import { PageBar, ViewLinks } from '@/components/page-bar'
import Link from 'next/link'
import { ScheduleSettings } from '@/components/schedule-settings'
import { hypothesisRoot } from '@/src/core/paths'
import { schedulerEnvironment, schedulerStatus } from '@/src/core/scheduler'
import { readRegistry } from '@/src/core/watch'
import { downloadFolder } from '@/src/core/download-folder'
import { ResearchSettings } from '@/components/research-settings'
import { DownloadSettings } from '@/components/download-settings'

export const dynamic = 'force-dynamic'
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams
  const downloads = view === 'downloads'
  const research = view === 'research'
  const root = hypothesisRoot()
  const registry = await readRegistry(root).catch(() => null)
  const status = await schedulerStatus(schedulerEnvironment(root)).catch(() => null)
  const enabledSearches = registry?.searches.filter((search) => search.enabled).length ?? 0
  return (
    <>
      <PageBar
        actions={downloads ? <Link href="/import">Import sources</Link> : <Link href="/searches">Saved searches</Link>}
      >
        <ViewLinks
          label="Settings views"
          links={[
            ['Schedule', '/settings'],
            ['Downloads', '/settings?view=downloads'],
            ['Research sources', '/settings?view=research'],
          ]}
          current={research ? '/settings?view=research' : downloads ? '/settings?view=downloads' : '/settings'}
        />
      </PageBar>
      <main className="wrap narrow settings">
        <h1>Settings</h1>
        {research ? (
          <ResearchSettings />
        ) : downloads ? (
          <DownloadSettings initial={await downloadFolder(root)} />
        ) : (
          <>
            <h2>Scheduled searches</h2>
            <p>
              Find new research in the background while you are signed in. Results remain separate from your library
              until you import a paper.
            </p>
            {registry && enabledSearches === 0 && (
              <p className="banner">
                No saved searches are enabled yet, so scheduled runs will not find papers.{' '}
                <Link href="/searches">Add or enable a search →</Link>
              </p>
            )}
            {registry && status ? (
              <ScheduleSettings initial={registry.schedule} initialStatus={status} />
            ) : (
              <p role="alert">Search settings could not be loaded. Check your search registry and try again.</p>
            )}
          </>
        )}
      </main>
    </>
  )
}
