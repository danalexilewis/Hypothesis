import { PageBar, ImportAction, ViewLinks } from '@/components/page-bar'
import Link from 'next/link'
import { Icon } from '@/components/icon'
import { references } from '@/lib/references'

export const dynamic = 'force-dynamic'

export default async function ReferencesPage({ searchParams }: { searchParams: Promise<{ sort?: string }> }) {
  const { papers } = await references()
  const recent = (await searchParams).sort === 'recent'
  const ordered = recent ? [...papers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : papers
  return (
    <>
      <PageBar actions={<ImportAction />}>
        <ViewLinks
          label="Sort sources"
          links={[
            ['Title A–Z', '/references'],
            ['Recently added', '/references?sort=recent'],
          ]}
          current={recent ? '/references?sort=recent' : '/references'}
        />
      </PageBar>
      <main className="wrap notebook-content">
        <h1>Sources</h1>
        {papers.length ? (
          <section className="notebook-group">
            <div className="between">
              <span className="meta">
                {papers.length} {papers.length === 1 ? 'source' : 'sources'}
              </span>
              <Link href="/import?view=history">Import history</Link>
            </div>
            <ul className="note-list">
              {ordered.map((paper) => (
                <li key={paper.id}>
                  <Link href={'/references/' + paper.id + (recent ? '?from=recent' : '?from=sources')}>
                    <Icon name="book" size={21} />
                    <span>
                      <strong>{paper.title}</strong>
                      <small>
                        {paper.method === 'transcription'
                          ? 'Transcription'
                          : paper.method === 'local-text'
                            ? 'Text source'
                            : paper.method === 'shared-text' || paper.method === 'shared-markdown'
                              ? 'Shared Markdown'
                              : 'PDF'}{' '}
                        · Added{' '}
                        {new Date(paper.updatedAt).toLocaleDateString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })}
                      </small>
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
            <Link className="action" href="/handbook#import-sources">
              How import works <Icon name="right" />
            </Link>
          </section>
        )}
      </main>
    </>
  )
}
