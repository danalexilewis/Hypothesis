import { PageBar, ViewLinks, NoteEditorBar } from '@/components/page-bar'
import Link from 'next/link'
import { notebook, targets } from '@/lib/notebook'
import { NoteWorkspace } from '@/components/note-workspace'
import { Icon } from '@/components/icon'
import { NoteList } from '@/components/note-list'

export const dynamic = 'force-dynamic'

export default async function NotebookIndex({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; view?: string }>
}) {
  const { notes } = await notebook()
  const query = await searchParams
  const create = query.new === '1'
  const quotes = query.view === 'quotes'
  const visible = quotes ? notes.filter((note) => note.highlights.length > 0) : notes
  return (
    <>
      {create ? (
        <NoteEditorBar cancel="/notes" />
      ) : (
        <PageBar
          actions={
            <Link className="bar-primary" href="/notes?new=1">
              <Icon name="plus" />
              New note
            </Link>
          }
        >
          <ViewLinks
            label="Notebook views"
            links={[
              ['All notes', '/notes'],
              ['With quotes', '/notes?view=quotes'],
            ]}
            current={quotes ? '/notes?view=quotes' : '/notes'}
          />
        </PageBar>
      )}
      <main className="wrap notebook-content">
        <h1>{create ? 'New note' : 'Notebook'}</h1>
        {create ? (
          <NoteWorkspace key="new" edit targets={await targets()} />
        ) : (
          <>
            {quotes && !visible.length && notes.length > 0 && (
              <p className="page-description">
                Select a passage in <Link href="/references">Sources</Link> and save it to a note to see it here.
              </p>
            )}
            {!notes.length && (
              <section className="margin-note notebook-empty">
                <h2>Start your first note</h2>
                <p>
                  Choose <strong>New note</strong> to write. Type @ to link a paper, note or citation.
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
            {visible.length > 0 && (
              <section className="notebook-group">
                <div className="between">
                  <span className="meta">
                    {visible.length} {visible.length === 1 ? 'note' : 'notes'}
                  </span>
                  <Link href="/graph?view=linked">Citation graph</Link>
                </div>
                <NoteList notes={visible} />
              </section>
            )}
          </>
        )}
      </main>
    </>
  )
}
