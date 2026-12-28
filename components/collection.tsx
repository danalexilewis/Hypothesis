import Link from 'next/link'
import { CreateEntry } from './create-entry'
import { Icon } from './icon'

export function Collection({ entries }: { entries: { id: string; title: string }[] }) {
  return (
    <main className="wrap collection">
      <h1>Projects</h1>
      <p className="intro">Write a draft with numbered citations from saved quotes.</p>
      <div className="columns">
        <CreateEntry kind="project" />
        <section className="saved">
          <h2>
            Your projects <small>{entries.length}</small>
          </h2>
          {entries.length ? (
            <ul>
              {entries.map(({ id, title }) => (
                <li key={id}>
                  <Link href={'/projects/' + id}>
                    <Icon name="folder" size={21} />
                    <span>{title}</span>
                    <Icon name="next" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>Give your project a title to open a blank draft. You can add quotes from the library at any time.</p>
          )}
        </section>
      </div>
    </main>
  )
}
