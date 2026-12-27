'use client'

import { Command } from 'cmdk'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? '/lewis'

interface Hit {
  title: string
  href: string
  snippet: string
  collection: string
}

export function Commander() {
  const router = useRouter()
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
    const handle = setTimeout(() => {
      void fetch(`${base}/api/search?q=${encodeURIComponent(query)}&limit=8`)
        .then((response) => response.json())
        .then((body: { hits?: Hit[] }) => setHits(body.hits ?? []))
        .catch(() => setHits([]))
    }, 180)
    return () => clearTimeout(handle)
  }, [open, query])

  if (!open) return null

  function go(href: string) {
    setOpen(false)
    router.push(href)
  }

  return (
    <div className="commander" onClick={() => setOpen(false)}>
      <div onClick={(event) => event.stopPropagation()}>
        <Command label="Lewis commander">
          <Command.Input value={query} onValueChange={setQuery} placeholder="Search the library, or jump" autoFocus />
          <Command.List>
            <Command.Empty>No matches yet. Enter a word from a paper.</Command.Empty>
            <Command.Group heading="Library">
              {hits.map((hit) => (
                <Command.Item key={`${hit.href}-${hit.snippet.slice(0, 24)}`} value={`${hit.title} ${hit.snippet}`} onSelect={() => go(hit.href)}>
                  <strong>{hit.title}</strong>
                  <div className="lewis-meta">
                    {hit.collection} — {hit.snippet.slice(0, 140)}
                  </div>
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Go">
              <Command.Item
                onSelect={() => {
                  const command = `qmd --index lewis search ${JSON.stringify(query || '<query>')} --json`
                  void navigator.clipboard.writeText(command)
                  setOpen(false)
                }}
              >
                Copy the bot command
              </Command.Item>
              <Command.Item onSelect={() => go('/')}>Search</Command.Item>
              <Command.Item onSelect={() => go('/handbook')}>Handbook</Command.Item>
              <Command.Item onSelect={() => go('/references')}>References</Command.Item>
              <Command.Item onSelect={() => go('/projects')}>Projects</Command.Item>
              <Command.Item onSelect={() => go('/graph')}>Graph</Command.Item>
              <Command.Item onSelect={() => go('/import')}>Import</Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
