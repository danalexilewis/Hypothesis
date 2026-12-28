'use client'

import { resultSnippet, resultUrl } from './passages'
import { Command } from 'cmdk'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './icon'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

interface Hit {
  title: string
  href: string
  snippet: string
  collection: string
  page: number | null
}

export function Commander() {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setHits([])
      return
    }
    const controller = new AbortController()
    const handle = setTimeout(() => {
      void fetch(`${base}/api/search?q=${encodeURIComponent(query)}&limit=8`, { signal: controller.signal })
        .then((response) => response.json())
        .then((body: { hits?: Hit[] }) => setHits(body.hits ?? []))
        .catch(() => {
          if (!controller.signal.aborted) setHits([])
        })
    }, 180)
    return () => {
      controller.abort()
      clearTimeout(handle)
    }
  }, [open, query])

  useEffect(() => {
    const panel = dialog.current
    if (open) panel?.showModal()
    else panel?.close()
  }, [open])

  function go(href: string) {
    setOpen(false)
    router.push(href)
  }

  return (
    <dialog
      ref={dialog}
      className="commander"
      aria-label="Search and navigation"
      onCancel={() => setOpen(false)}
      onClick={() => setOpen(false)}
    >
      <div onClick={(event) => event.stopPropagation()}>
        {open && (
          <Command label="Hypothesis commander">
            <div className="command-search">
              <Icon name="search" size={22} />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Search the library, or jump"
                autoFocus
              />
              <button aria-label="Close search" type="button" onClick={() => setOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <Command.List>
              <Command.Empty>No matches yet. Enter a word from a paper.</Command.Empty>
              {query.trim() && (
                <Command.Item
                  value={query + ' search library'}
                  onSelect={() => go('/?q=' + encodeURIComponent(query.trim()))}
                >
                  Search for “{query.trim()}”
                </Command.Item>
              )}
              <Command.Group heading="Library">
                {hits.map((hit) => (
                  <Command.Item
                    key={`${hit.href}-${hit.snippet.slice(0, 24)}`}
                    value={`${hit.title} ${hit.snippet}`}
                    onSelect={() => go(resultUrl(hit, query))}
                  >
                    <strong>{hit.title}</strong>
                    <div className="meta">
                      {hit.collection} — {resultSnippet(hit).slice(0, 140)}
                    </div>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Go to">
                <Command.Item onSelect={() => go('/handbook/agents')}>Connect an agent</Command.Item>
                <Command.Item onSelect={() => go('/')}>Library</Command.Item>
                <Command.Item onSelect={() => go('/handbook')}>Help</Command.Item>
                <Command.Item onSelect={() => go('/notes')}>Notebook</Command.Item>
                <Command.Item onSelect={() => go('/todos')}>To-dos</Command.Item>
                <Command.Item onSelect={() => go('/projects')}>Project drafts</Command.Item>
                <Command.Item onSelect={() => go('/searches')}>Searches</Command.Item>
                <Command.Item onSelect={() => go('/graph')}>Graph</Command.Item>
                <Command.Item onSelect={() => go('/import')}>Import PDFs</Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        )}
      </div>
    </dialog>
  )
}
