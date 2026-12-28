import Link from 'next/link'
import type { Note } from '@/src/core/notes'
import { Icon } from './icon'

export function NoteList({ notes }: { notes: Note[] }) {
  return (
    <ul className="note-list">
      {notes.map((note) => (
        <li key={note.id}>
          <Link href={'/notes/' + note.id}>
            <Icon name={note.highlights[0] ? 'quote' : 'note'} size={21} />
            <span>
              <strong>{note.title}</strong>
              {note.highlights[0] && <span className="excerpt">“{note.highlights[0].exact}”</span>}
              <small>
                {note.highlights[0]
                  ? note.highlights.length + (note.highlights.length === 1 ? ' quote' : ' quotes')
                  : 'Note'}{' '}
                ·{' '}
                {new Date(note.created).toLocaleDateString('en-GB', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  timeZone: 'UTC',
                })}
              </small>
            </span>
            <Icon name="next" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
