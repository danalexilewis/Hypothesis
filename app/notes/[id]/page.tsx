import { PageBar, BackLink, NoteEditorBar } from '@/components/page-bar'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { LinkedText } from '@/components/linked-text'
import { CitedDraft } from '@/components/citation-inspector'
import { Connections } from '@/components/connections'
import { todoUrl } from '@/src/core/links'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { toString } from 'mdast-util-to-string'
import { NoteWorkspace } from '@/components/note-workspace'
import { Icon } from '@/components/icon'
import { notebook, targets } from '@/lib/notebook'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import { isUnpagedSource } from '@/src/core/source-text'

export const dynamic = 'force-dynamic'

export default async function NotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ edit?: string }>
}) {
  const { id } = await params
  const { notes } = await notebook()
  const note = notes.find((n) => n.id === id)
  if (!note) notFound()
  const edit = (await searchParams).edit === '1'
  const manifest = await loadManifest(hypothesisRoot())
  const unpagedReferences = note.highlights
    .filter((highlight) => isUnpagedSource(manifest.documents[highlight.referenceId]?.method))
    .map((highlight) => highlight.referenceId)
  const outline = edit
    ? []
    : fromMarkdown(note.body).children.flatMap((node) =>
        node.type === 'heading' ? [{ title: toString(node), url: '#section-' + node.position?.start.line }] : [],
      )
  return (
    <>
      {edit ? (
        <NoteEditorBar cancel={'/notes/' + id} />
      ) : (
        <PageBar
          actions={
            <Link className="bar-primary" href={'/notes/' + id + '?edit=1'}>
              Edit note
            </Link>
          }
        >
          <BackLink href="/notes">All notes</BackLink>
        </PageBar>
      )}
      <main className="wrap notebook-content">
        <h1>{edit ? 'Edit note' : note.title}</h1>
        <NoteWorkspace
          key={note.revision + String(edit)}
          note={note}
          edit={edit}
          outline={outline}
          targets={(await targets()).filter((t) => t.href !== '/notes/' + id)}
          unpagedReferences={unpagedReferences}
          connections={<Connections href={'/notes/' + id} compact />}
        >
          {!edit && (
            <div className="prose">
              <CitedDraft citations={note.citations}>
                <LinkedText body={note.body} />
              </CitedDraft>
              {!note.body && (
                <Link className="action" href={'/notes/' + id + '?edit=1'}>
                  Add your thoughts <Icon name="right" />
                </Link>
              )}
            </div>
          )}
          {note.highlights.map((highlight, i) => (
            <aside className="margin-note source-note" key={i} id={'quote-' + i}>
              <div className="between">
                <h2>Quote {i + 1}</h2>
                <Link className="action" href={todoUrl('/notes/' + id + '#quote-' + i)}>
                  <Icon name="plus" /> Check citation
                </Link>
              </div>
              <blockquote>“{highlight.exact}”</blockquote>
              <Link
                className="action"
                href={
                  '/references/' +
                  highlight.referenceId +
                  '?note=' +
                  id +
                  '&quoteIndex=' +
                  i +
                  '#page-' +
                  highlight.page
                }
              >
                {highlight.title} ·{' '}
                {unpagedReferences.includes(highlight.referenceId) ? 'Document' : `Page ${highlight.page}`}{' '}
                <Icon name="right" />
              </Link>
            </aside>
          ))}
        </NoteWorkspace>
      </main>
    </>
  )
}
