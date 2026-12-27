import Link from 'next/link'
import { hypothesisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'

export const dynamic = 'force-dynamic'

export default async function ReferencesPage() {
  const manifest = await loadManifest(hypothesisRoot())
  const documents = Object.values(manifest.documents).sort((a, b) => a.title.localeCompare(b.title))

  return (
    <main className="hypothesis-main">
      <h1>References</h1>
      <p className="hypothesis-meta">{documents.length} assembled studies. The PDF stays where it was imported from.</p>
      {documents.length === 0 ? (
        <p>
          No studies yet. <Link href="/import">Import published PDFs</Link> to get started.
        </p>
      ) : (
        <ul>
          {documents.map((document) => (
            <li key={document.id}>
              <Link href={`/references/${document.id}`}>{document.title}</Link>
              <span className="hypothesis-meta"> · {document.id} · v{document.version}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
