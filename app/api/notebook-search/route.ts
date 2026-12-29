import { visibleText } from '@/src/core/links'
import { listNotes } from '@/src/core/notes'
import { hypothesisRoot } from '@/src/core/paths'
export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get('query')?.trim().toLowerCase() ?? ''
  const notes = await listNotes(hypothesisRoot())
  return Response.json(notes.filter((note) => term && [note.title, visibleText(note.body), ...note.highlights.flatMap((h) => [h.exact, h.title])].join(' ').toLowerCase().includes(term)).map((note) => ({ title: note.title, content: [note.title, visibleText(note.body), ...note.highlights.flatMap((h) => [h.exact, h.title])].join('\n'), href: '/notes/' + note.id, snippet: visibleText(note.body).slice(0, 180), collection: 'Notebook', page: null })))
}
