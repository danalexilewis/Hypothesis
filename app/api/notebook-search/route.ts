import { visibleText } from '@/src/core/links'
import { createSearchAPI } from 'fumadocs-core/search/server'
import { listNotes } from '@/src/core/notes'
import { hypothesisRoot } from '@/src/core/paths'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const notes = await listNotes(hypothesisRoot())
  return createSearchAPI('simple', {
    indexes: notes.map((note) => ({
      title: note.title,
      content: [visibleText(note.body), ...note.highlights.flatMap((h) => [h.exact, h.title])]
        .filter(Boolean)
        .join('\n'),
      url: '/notes/' + note.id,
    })),
  }).GET(request)
}
