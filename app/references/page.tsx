import Link from 'next/link'
import { Icon } from '@/components/icon'
import { references } from '@/lib/references'

export const dynamic = 'force-dynamic'

export default async function ReferencesPage() {
  const { papers } = await references()
  return (
    <div>
      <div className="wrap notebook-content">
        <div className="between">
          <h1>Sources</h1>
          <Link className="primary" href="/import">
            <Icon name="plus" /> Import sources
          </Link>
        </div>
        <p className="page-description">Papers and documents imported into your library. Open a source to read it and save passages to your notebook.</p>
        {papers.length ? (
          <section className="notebook-group">
            <div className="between"><h2>All sources <small>{papers.length}</small></h2></div>
            <ul className="note-list">
              {papers.map((paper) => (
                <li key={paper.id}>
                  <Link href={'/references/' + paper.id}>
                    <Icon name="book" size={21} />
                    <span>
                      <strong>{paper.title}</strong>
                      <small>{paper.method === 'transcription' ? 'Transcription' : paper.method === 'local-text' ? 'Text source' : paper.method === 'shared-text' || paper.method === 'shared-markdown' ? 'Shared Markdown' : 'PDF'} · Added {new Date(paper.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</small>
                    </span>
                    <Icon name="next" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <section className="margin-note notebook-empty">
            <h2>Start with a paper</h2>
            <p>Import a paper or document to read it here and search its text. Your files stay on this computer.</p>
            <Link className="action" href="/import">Import sources <Icon name="right" /></Link>
          </section>
        )}
      </div>
    </div>
  )
}
