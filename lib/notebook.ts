import { cache } from 'react'
import { listNotes } from '@/src/core/notes'
import { graphPath, hypothesisRoot, readJson } from '@/src/core/paths'
import { loadManifest } from '@/src/core/store'
import type { GraphFile } from '@/src/core/types'
import type { Target } from '@/src/core/links'
import { isUnpagedSource } from '@/src/core/source-text'

export const notebook = cache(async () => {
  const root = hypothesisRoot()
  const notes = await listNotes(root)
  return { notes }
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
    result.push({ kind: 'Paper', title: doc.title, href: '/references/' + doc.id, sourceSha256: doc.sourceSha256 })
  for (const note of notes) {
    const href = '/notes/' + note.id
    result.push({ kind: 'Note', title: note.title, href })
    note.highlights.forEach((h, i) =>
      result.push({
        kind: 'Citation',
        title: h.title + (isUnpagedSource(documents[h.referenceId]?.method) ? ' · Document' : ' · p. ' + h.page) + ' · ' + (i + 1),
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
