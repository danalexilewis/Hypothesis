import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { notFound } from 'next/navigation'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { hypothesisRoot, notesDir } from '@/src/core/paths'

export const dynamic = 'force-dynamic'

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!ID.test(id)) notFound()
  let raw: string
  try {
    raw = await readFile(path.join(notesDir(hypothesisRoot()), `${id}.md`), 'utf8')
  } catch {
    notFound()
  }
  const parsed = parseFrontmatter(raw)
  const title = typeof parsed?.data.title === 'string' ? parsed.data.title : id

  return (
    <main className="hypothesis-main">
      <h1>{title}</h1>
      {(parsed?.body ?? raw).split(/\n\n+/).map((paragraph, index) => (
        <p key={index}>{paragraph}</p>
      ))}
    </main>
  )
}
