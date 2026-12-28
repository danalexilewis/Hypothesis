import { targets } from '@/lib/notebook'
import { hypothesisRoot } from '@/src/core/paths'
import { listTodos } from '@/src/core/todos'
import { TaskControl } from '@/components/todo-list'
import { LinkedText } from '@/components/linked-text'

export const dynamic = 'force-dynamic'

export default async function TodoPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const [tasks, options, query] = await Promise.all([listTodos(hypothesisRoot()), targets(), searchParams])
  const target = options.find((o) => o.href === query.link)
  const initial = target
    ? target.kind === 'Paper'
      ? 'Process paper'
      : target.kind === 'Citation'
        ? 'Check citation'
        : 'Review note'
    : ''
  return (
    <main className="wrap narrow todos">
      <h1>To-dos</h1>
      <p className="intro">Keep track of papers to process, notes to review and citations to check.</p>
      <TaskControl targets={options} initial={initial} linked={target} key={target?.href} />
      {[false, true].map((done) => {
        const group = tasks.filter((t) => t.done === done)
        if (done && !group.length) return null
        return (
          <section key={String(done)} className={done ? 'completed' : ''}>
            <h2>
              {done ? 'Completed' : 'Open'} <small>{group.length}</small>
            </h2>
            {!group.length && <p className="meta">No open to-dos.</p>}
            <ul>
              {group.map((t) => (
                <TaskControl key={t.id} id={t.id} done={t.done}>
                  <LinkedText body={t.body} />
                </TaskControl>
              ))}
            </ul>
          </section>
        )
      })}
    </main>
  )
}
