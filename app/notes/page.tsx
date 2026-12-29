import Link from 'next/link'
import { notebook, targets } from '@/lib/notebook'
import { NoteWorkspace } from '@/components/note-workspace'
import { Icon } from '@/components/icon'
import { NoteList } from '@/components/note-list'

export const dynamic = 'force-dynamic'

export default async function NotebookIndex({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { notes, groups } = await notebook()
  const query = await searchParams
  const create = query.new === '1'
  return (
    <div>
      <div className={'wrap notebook-content' + (create ? ' has-details' : '')}>
        <div className="between">
          <h1>{create ? 'New note' : 'Notebook'}</h1>
          {!create && (
            <Link className="primary" href="/notes?new=1">
              <Icon name="plus" /> New note
            </Link>
          )}
        </div>
        {create ? (
          <NoteWorkspace key="new" edit targets={await targets()} />
        ) : (
          <>
            <p className="page-description">
              Your Notebook holds personal notes and saved quotes. Type @ while writing to link them. Help contains the bundled guides.
            </p>
            {!notes.length && (
              <section className="margin-note notebook-empty">
                <h2>Start your first page</h2>
                <p>
                  Choose <strong>New note</strong> and write as you would in a document. Use the toolbar for headings,
                  lists and emphasis.
                </p>
                <p>
                  While reading a paper, select a passage and choose <strong>Save to notebook</strong> to keep it here
                  with a link back to the page.
                </p>
                <Link className="action" href="/">
                  Browse the library <Icon name="right" />
                </Link>
              </section>
            )}
            {groups.map((group) => (
              <section className="notebook-group" key={group.title}>
                <div className="between">
                  <h2>{group.title}</h2>
                </div>
                <NoteList notes={group.notes} />
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  )
}
