'use client'

import { resultSnippet, resultUrl } from './passages'
import { Command } from 'cmdk'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon } from './icon'
import { peerSharingEnabled } from '@/src/core/sharing-availability'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/hypothesis'

interface Hit {
  title: string
  href: string
  snippet: string
  collection: string
  page: number | null
}

const destinations = [
  ['Connect an agent', '/handbook/agents'],
  ['Library', '/'],
  ['New findings', '/?view=findings'],
  ['Sources', '/references'],
  ['Help', '/handbook'],
  ['Notebook', '/notes'],
  ['Sharing', '/sharing'],
  ['To-dos', '/todos'],
  ['Saved searches', '/searches'],
  ['Citation graph', '/graph'],
  ['Import sources', '/import'],
  ['Settings', '/settings'],
] as const

type SearchState = { query: string; status: 'loading' | 'success' | 'error'; hits: Hit[]; indexWarning?: boolean }

export function Commander() {
  const router = useRouter()
  const path = usePathname()
  const [contextual, setContextual] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<SearchState | null>(null)
  const [attempt, setAttempt] = useState(0)
  const scope = contextual
    ? path.startsWith('/notes')
      ? 'Notebook'
      : path.startsWith('/references')
        ? 'Sources'
        : 'Help'
    : 'Library'
  const term = query.trim()
  const currentSearch = search?.query === term ? search : null
  const navigation = destinations.filter(
    ([label, href]) =>
      (peerSharingEnabled || href !== '/sharing') &&
      term
        .toLowerCase()
        .split(/\s+/)
        .every((word) => label.toLowerCase().includes(word)),
  )

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (event.shiftKey !== contextual) setQuery('')
        setContextual(event.shiftKey)
        setOpen((value) => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contextual])

  useEffect(() => {
    if (!open || term.length < 2) {
      setSearch(null)
      return
    }
    const controller = new AbortController()
    let active = true
    setSearch({ query: term, status: 'loading', hits: [] })
    const handle = setTimeout(() => {
      const contextualApi = path.startsWith('/notes')
        ? 'notebook-search'
        : path.startsWith('/references')
          ? 'reference-search'
          : 'docs-search'
      const url = contextual
        ? `${base}/api/${contextualApi}?query=${encodeURIComponent(term)}`
        : `${base}/api/search?q=${encodeURIComponent(term)}&limit=8`
      void fetch(url, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error('Search failed')
          return response.json()
        })
        .then((body: { hits?: Hit[]; index?: { ok?: boolean } } | Hit[]) => {
          const hits = Array.isArray(body) ? body : body.hits
          if (!Array.isArray(hits)) throw new Error('Invalid search response')
          if (active)
            setSearch({
              query: term,
              status: 'success',
              hits,
              indexWarning: !Array.isArray(body) && body.index?.ok === false,
            })
        })
        .catch(() => {
          if (active) setSearch({ query: term, status: 'error', hits: [] })
        })
    }, 180)
    return () => {
      active = false
      controller.abort()
      clearTimeout(handle)
    }
  }, [open, term, attempt, contextual, path])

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
          <Command label="Hypothesis commander" shouldFilter={false}>
            <div className="command-search">
              <Icon name="search" size={22} />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder={contextual ? `Search ${scope}` : 'Search the library, or jump'}
                autoFocus
              />
              <button aria-label="Close search" type="button" onClick={() => setOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <Command.List>
              {term.length >= 2 && (!currentSearch || currentSearch.status === 'loading') && (
                <div role="status">Searching {scope}…</div>
              )}
              {currentSearch?.status === 'error' && (
                <div role="alert">
                  Library search failed.{' '}
                  <button type="button" onClick={() => setAttempt((value) => value + 1)}>
                    Try again
                  </button>
                </div>
              )}
              {currentSearch?.status === 'success' && currentSearch.indexWarning && (
                <div role="status">Results may be incomplete while the search index needs attention.</div>
              )}
              {currentSearch?.status === 'success' && currentSearch.hits.length === 0 && (
                <div role="status">No matches in {scope}.</div>
              )}
              {!contextual && query.trim() && (
                <Command.Item
                  value={query + ' search library'}
                  onSelect={() => go('/?q=' + encodeURIComponent(query.trim()))}
                >
                  Search for “{query.trim()}”
                </Command.Item>
              )}
              <Command.Group heading={scope}>
                {currentSearch?.hits.map((hit) => (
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
              {!contextual && navigation.length > 0 && (
                <Command.Group heading="Go to">
                  {navigation.map(([label, href]) => (
                    <Command.Item key={href} onSelect={() => go(href)}>
                      {label}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        )}
      </div>
    </dialog>
  )
}
