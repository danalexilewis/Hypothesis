import Link from 'next/link'
import { lewisRoot } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'

export const dynamic = 'force-dynamic'

export default async function ReferencesPage() {
  const manifest = await loadManifest(lewisRoot())
  const documents = Object.values(manifest.documents).sort((a, b) => a.title.localeCompare(b.title))

  return (
    <main className="lewis-main">
      <h1>References</h1>
      <p className="lewis-meta">{documents.length} assembled studies. The PDF stays where it was imported from.</p>
      {documents.length === 0 ? (
        <p>
          No studies yet. On this machine run <code>lewis ingest &lt;folder&gt;</code>.
        </p>
      ) : (
        <ul>
          {documents.map((document) => (
            <li key={document.id}>
              <Link href={`/references/${document.id}`}>{document.title}</Link>
              <span className="lewis-meta"> · {document.id} · v{document.version}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
