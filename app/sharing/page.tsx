import { notebook } from '@/lib/notebook'
import { references } from '@/lib/references'
import { SharingWorkspace } from '@/components/sharing-workspace'
import { peerSharingEnabled } from '@/src/core/sharing-availability'
import Link from 'next/link'

export const dynamic = 'force-dynamic'
export default async function SharingPage() {
  if (!peerSharingEnabled) return <main className="wrap"><h1>Sharing</h1><p>Sharing is being revisited. Your papers and notes remain in your library.</p><Link href="/">Return to your library</Link></main>
  const [{ papers }, { notes }] = await Promise.all([references(), notebook()])
  const items = [
    ...papers.map((paper) => ({ kind: 'paper' as const, id: paper.id, title: paper.title })),
    ...notes.map((note) => ({ kind: 'note' as const, id: note.id, title: note.title })),
  ]
  return <main className="wrap"><SharingWorkspace items={items} /></main>
}
