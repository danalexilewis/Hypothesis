import Link from 'next/link'
import { notebook } from '@/lib/notebook'
import { links, pointsTo, todoUrl } from '@/src/core/links'
import { hypothesisRoot } from '@/src/core/paths'
import { listTodos } from '@/src/core/todos'
import { TaskControl } from './todo-list'
import { LinkedText } from './linked-text'
import { Icon } from './icon'

export async function Connections({ href, compact = false, sourceSha256 }: { href: string; compact?: boolean; sourceSha256?: string }) {
  const [{ notes }, todos] = await Promise.all([notebook(), listTodos(hypothesisRoot())])
  const related = notes.filter(
    (n) =>
      '/notes/' + n.id !== href &&
      (n.highlights.some((h) => '/references/' + h.referenceId === href) ||
        n.citations?.works.some(work => work.sourceSha256 === sourceSha256) || pointsTo(links(n.body), href)),
  )
  const tasks = todos.filter((t) => !t.done && pointsTo(links(t.body), href))
  if (compact)
    return (
      <>
        {related.length > 0 && (
          <section>
            <h2>Linked from</h2>
            {related.map((n) => (
              <Link key={n.id} href={'/notes/' + n.id}>
                <Icon name="note" />
                {n.title}
              </Link>
            ))}
          </section>
        )}
        <section className="connections">
          <h2>
            Linked to-dos <small>{tasks.length}</small>
          </h2>
          <ul>
            {tasks.map((t) => (
              <TaskControl key={t.id} id={t.id} done={t.done}>
                <LinkedText body={t.body} />
              </TaskControl>
            ))}
          </ul>
          <Link className="action" href={todoUrl(href)}>
            <Icon name="plus" /> Add to-do
          </Link>
        </section>
      </>
    )
  return (
    <section className="connections">
      <div className="between">
        <h2>Linked notes &amp; to-dos</h2>
        <Link className="action" href={todoUrl(href)}>
          <Icon name="plus" /> Add to-do
        </Link>
      </div>
      <ul>
        {related.map((n) => (
          <li key={n.id}>
            <Link className="action" href={'/notes/' + n.id}>
              <Icon name="note" />
              {n.title}
            </Link>
          </li>
        ))}
        {tasks.map((t) => (
          <TaskControl key={t.id} id={t.id} done={t.done}>
            <LinkedText body={t.body} />
          </TaskControl>
        ))}
      </ul>
      {!related.length && !tasks.length && <p className="meta">Use @ in another note or to-do to link it here.</p>}
    </section>
  )
}
