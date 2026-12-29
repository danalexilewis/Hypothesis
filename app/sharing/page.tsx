import { PageBar, BackLink } from '@/components/page-bar'
import { notebook } from '@/lib/notebook'
import { references } from '@/lib/references'
import { SharingWorkspace } from '@/components/sharing-workspace'
import { peerSharingEnabled } from '@/src/core/sharing-availability'

export const dynamic = 'force-dynamic'
export default async function SharingPage() {
  if (!peerSharingEnabled)
    return (
      <>
        <PageBar>
          <BackLink href="/">Library</BackLink>
        </PageBar>
        <main className="wrap">
          <h1>Sharing</h1>
          <p>Sharing is being revisited. Your papers and notes remain in your library.</p>
        </main>
      </>
    )
  const [{ papers }, { notes }] = await Promise.all([references(), notebook()])
  const items = [
    ...papers.map((paper) => ({ kind: 'paper' as const, id: paper.id, title: paper.title })),
    ...notes.map((note) => ({ kind: 'note' as const, id: note.id, title: note.title })),
  ]
  return <SharingWorkspace items={items} />
}
