import { cache } from 'react'
import type { Root, Folder } from 'fumadocs-core/page-tree'
import { listNotes } from '@/src/core/notes'
import { graphPath, hypothesisRoot, readJson } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import type { GraphFile } from '@/src/core/types'
import type { Target } from '@/src/core/links'

export const notebook = cache(async () => {
  const root = hypothesisRoot()
  const notes = await listNotes(root)
  const groups = [
    { title: 'Notes', notes: notes.filter((n) => !n.highlights.length) },
    { title: 'With quotes', notes: notes.filter((n) => n.highlights.length) },
  ].filter((group) => group.notes.length)
  const folders: Folder[] = groups.map((group) => ({
    type: 'folder',
    name: group.title,
    defaultOpen: true,
    children: group.notes.map((n) => ({ type: 'page', name: n.title, url: '/notes/' + n.id })),
  }))
  const tree: Root = {
    name: 'Notebook',
    children: [{ type: 'page', name: 'All notes', url: '/notes' }, ...folders],
  }
  return { notes, groups, tree }
})

export const targets = cache(async () => {
  const root = hypothesisRoot()
  const [{ notes }, { documents }, graph] = await Promise.all([
    notebook(),
    loadManifest(root),
    readJson<GraphFile>(graphPath(root), { nodes: [], edges: [] }),
  ])
  const result: Target[] = []
  for (const doc of Object.values(documents))
    result.push({ kind: 'Paper', title: doc.title, href: '/references/' + doc.id })
  for (const note of notes) {
    const href = '/notes/' + note.id
    result.push({ kind: 'Note', title: note.title, href })
    note.highlights.forEach((h, i) =>
      result.push({
        kind: 'Citation',
        title: h.title + ' · p. ' + h.page + ' · ' + (i + 1),
        href: href + '#quote-' + i,
        excerpt: h.exact.slice(0, 180),
      }),
    )
  }
  for (const node of graph.nodes) {
    if (node.kind === 'citation' && node.href) result.push({ kind: 'Citation', title: node.title, href: node.href })
  }
  return result
})
