'use client'
import { useId, useMemo, useRef, useState } from 'react'
import Fuse from 'fuse.js'
import { mention, type Target } from '@/src/core/links'

export function useMentions(targets: Target[], onSelect: (item: Target) => void) {
  const id = useId()
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState<string | null>(null)
  const search = useMemo(
    () => new Fuse(targets, { keys: ['title', 'excerpt', 'kind'], threshold: 0.38, ignoreLocation: true }),
    [targets],
  )
  const options = query ? search.search(query, { limit: 7 }).map((hit) => hit.item) : targets.slice(0, 7)
  function close() {
    setQuery(null)
  }
  function choose(item: Target) {
    close()
    onSelect(item)
  }
  function update(prefix: string) {
    const match = /(?:^|\s)@([^@\n]{0,80})$/.exec(prefix)
    setQuery(match ? match[1].trim() : null)
    setActive(0)
  }
  function key(event: Pick<KeyboardEvent, 'key' | 'preventDefault'>) {
    if (query === null) return false
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
      const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
      setActive(next)
      document.getElementById(id + '-' + next)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && options[active]) choose(options[active])
    else if (event.key === 'Escape') close()
    else return false
    event.preventDefault()
    return true
  }
  const list = query !== null && (
    <div role="listbox" id={id} aria-label="Links" className="suggestions">
      {options.map((item, i) => (
        <button
          role="option"
          type="button"
          tabIndex={-1}
          id={id + '-' + i}
          aria-selected={active === i}
          key={item.href}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => choose(item)}
        >
          <small>{item.kind}</small>
          <span>
            {item.title}
            {item.excerpt && <small>{item.excerpt}</small>}
          </span>
        </button>
      ))}
      {!options.length && <p role="status">No matches. Try part of a title or quote.</p>}
    </div>
  )
  return { update, key, close, list, id, active: query !== null && options[active] ? id + '-' + active : undefined }
}

export function TaskField({ targets, initial = '', linked }: { targets: Target[]; initial?: string; linked?: Target }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [value, setValue] = useState(initial)
  const [items, setItems] = useState<Target[]>(linked ? [linked] : [])
  const id = useId()
  const menu = useMentions(targets, (item) => {
    const cursor = field.current!.selectionStart
    const start = value.lastIndexOf('@', cursor - 1)
    if (start < 0) return
    if (!items.some((t) => t.href === item.href)) setItems([...items, item])
    setValue(value.slice(0, start) + value.slice(cursor))
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(start, start)
    })
  })
  return (
    <div className="mention-field">
      <label htmlFor={id}>
        To-do <span>(required)</span>
      </label>
      <textarea
        id={id}
        aria-label="To-do"
        className="field"
        required
        placeholder="Review the methods in @…"
        ref={field}
        value={value}
        rows={2}
        aria-describedby={id + '-help'}
        aria-controls={menu.list ? menu.id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={menu.active}
        onChange={(e) => {
          const text = e.target.value.replace(/[\r\n]+/g, ' ')
          setValue(text)
          menu.update(text.slice(0, e.target.selectionStart))
        }}
        onClick={(e) => menu.update(value.slice(0, e.currentTarget.selectionStart))}
        onBlur={menu.close}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || menu.key(e)) return
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) menu.close()
        }}
      />
      {menu.list}
      <input type="hidden" name="body" value={[value.trim(), ...items.map(mention)].join(' ')} />
      {items.length > 0 && (
        <div className="row task-links">
          {items.map((item) => (
            <button
              key={item.href}
              type="button"
              className="secondary"
              aria-label={'Remove link to ' + item.title}
              onClick={() => setItems(items.filter((t) => t.href !== item.href))}
            >
              <span>
                {item.kind} · {item.title}
              </span>{' '}
              ×
            </button>
          ))}
        </div>
      )}
      <small id={id + '-help'}>
        Type <strong>@</strong> to link a paper, note or citation.
      </small>
    </div>
  )
}
