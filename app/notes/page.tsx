import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import Link from 'next/link'
import { CreateNote } from '@/components/create-note'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { lewisRoot, notesDir } from '@/src/core/paths'

export const dynamic = 'force-dynamic'

export default async function NotesPage() {
  const notes = await listNotes()

  return (
    <main className="lewis-main">
      <h1>Notes</h1>
      <p className="lewis-meta">Notes are his own writing. They are indexed. They are not study text.</p>
      <CreateNote />
      {notes.length === 0 ? <p>No notes yet.</p> : null}
      <ul>
        {notes.map((note) => (
          <li key={note.id}>
            <Link href={`/notes/${note.id}`}>{note.title}</Link>
          </li>
        ))}
      </ul>
    </main>
  )
}

async function listNotes(): Promise<{ id: string; title: string }[]> {
  const directory = notesDir(lewisRoot())
  let names: string[]
  try {
    names = await readdir(directory)
  } catch {
    return []
  }
  const notes = []
  for (const name of names.filter((item) => item.endsWith('.md'))) {
    const id = name.slice(0, -3)
    const raw = await readFile(path.join(directory, name), 'utf8')
    const title = parseFrontmatter(raw)?.data.title
    notes.push({ id, title: typeof title === 'string' ? title : id })
  }
  return notes.sort((a, b) => a.title.localeCompare(b.title))
}
