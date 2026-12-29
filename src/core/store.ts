import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { links } from './links'
import { listNotes } from './notes'
import { parseFrontmatter } from './frontmatter'
import {
  failuresPath,
  graphPath,
  handbookDir,
  indexStatusPath,
  manifestPath,
  notesDir,
  projectsDir,
  readJson,
  receiptsPath,
  referencesDir,
  sha256,
  writeJson,
} from './paths'
import type {
  FailureRecord,
  GraphEdge,
  GraphFile,
  GraphNode,
  IndexStatus,
  Manifest,
  ProjectFile,
  Receipt,
} from './types'
import { readFile } from 'node:fs/promises'

export function emptyManifest(): Manifest {
  return { version: 1, documents: {} }
}

export async function loadManifest(root: string): Promise<Manifest> {
  return readJson<Manifest>(manifestPath(root), emptyManifest())
}

export async function saveManifest(root: string, manifest: Manifest): Promise<void> {
  await writeJson(manifestPath(root), manifest)
}

export async function loadFailures(root: string): Promise<FailureRecord[]> {
  return readJson<FailureRecord[]>(failuresPath(root), [])
}

export async function saveFailures(root: string, failures: FailureRecord[]): Promise<void> {
  await writeJson(failuresPath(root), failures)
}

export async function loadReceipts(root: string): Promise<Receipt[]> {
  return readJson<Receipt[]>(receiptsPath(root), [])
}

export async function saveReceipts(root: string, receipts: Receipt[]): Promise<void> {
  await writeJson(receiptsPath(root), receipts.slice(0, 200))
}

export async function loadIndexStatus(root: string): Promise<IndexStatus> {
  return readJson<IndexStatus>(indexStatusPath(root), {
    lastIndexedAt: null,
    fingerprint: null,
    documents: 0,
    engine: 'qmd',
    index: 'hypothesis',
    reason: null,
    ok: false,
    detail: null,
  })
}

export async function saveIndexStatus(root: string, status: IndexStatus): Promise<void> {
  await writeJson(indexStatusPath(root), status)
}

export async function fingerprintContent(root: string): Promise<string> {
  const files: string[] = []
  for (const directory of [referencesDir(root), notesDir(root), handbookDir(root)]) {
    await collect(directory, files)
  }
  files.sort()
  const parts: string[] = []
  // Bound parallel metadata reads without changing the fingerprint's order.
  for (let index = 0; index < files.length; index += 32) {
    const batch = files.slice(index, index + 32)
    const infos = await Promise.all(batch.map(file => stat(file)))
    for (let offset = 0; offset < batch.length; offset++) {
      parts.push(`${path.relative(root, batch[offset])}\0${infos[offset].size}\0${infos[offset].mtimeMs}\0${infos[offset].ctimeMs}`)
    }
  }
  return sha256(parts.join('\n'))
}

async function collect(directory: string, into: string[]): Promise<void> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const entry of entries) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) await collect(full, into)
    else if (/\.(md|mdx|json)$/.test(entry.name)) into.push(full)
  }
}

export async function buildGraph(root: string): Promise<GraphFile> {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  const manifest = await loadManifest(root)
  for (const document of Object.values(manifest.documents)) {
    nodes.push({
      id: document.id,
      title: document.title,
      kind: 'reference',
      href: `/references/${document.id}`,
    })
    let data: Record<string, unknown> | undefined
    try {
      data = parseFrontmatter(await readFile(document.markdownPath, 'utf8'))?.data
    } catch {
      data = undefined
    }
    const links = Array.isArray(data?.links) ? data.links : []
    for (const link of links) {
      if (!link || typeof link !== 'object') continue
      const record = link as Record<string, unknown>
      if (typeof record.target !== 'string') continue
      const origin = record.origin === 'manual' ? 'manual' : 'extracted'
      const target = record.target
      if (target.startsWith('doi:')) {
        if (!nodes.some((node) => node.id === target)) {
          nodes.push({ id: target, title: target.slice(4), kind: 'citation', href: '/graph#doi-' + sha256(target).slice(0,16) })
        }
        edges.push({ from: document.id, to: target, kind: 'doi', origin })
      } else {
        edges.push({ from: document.id, to: target, kind: String(record.kind ?? 'link'), origin })
      }
    }
  }

  const notes = await listNotes(root)
  const byHash = new Map(Object.values(manifest.documents).map(doc => [doc.sourceSha256, doc.id]))
  const known = new Map(nodes.map(n=>[n.href,n.id]))
  for (const note of notes) known.set('/notes/'+note.id,'note:'+note.id)
  for (const note of notes) {
    const id = 'note:' + note.id
    nodes.push({ id, title: note.title, kind: 'note', href: '/notes/' + note.id })
    for (const h of note.highlights) {
      if (manifest.documents[h.referenceId]) edges.push({ from: id, to: h.referenceId, kind: 'quote', origin: 'quote' })
    }
    for (const work of note.citations?.works ?? []) {
      const to = byHash.get(work.sourceSha256)
      if (to) edges.push({ from: id, to, kind: 'citation', origin: 'manual' })
    }
    for (const href of links(note.body)) {
      const to = known.get(href) ?? known.get(href.split(/[?#]/)[0])
      if (to) edges.push({ from: id, to, kind: 'mention', origin: 'manual' })
    }
  }
  nodes.sort((a, b) => a.title.localeCompare(b.title))
  await writeJson(graphPath(root), { nodes, edges })
  return { nodes, edges }
}

export async function listProjectSlugs(root: string): Promise<string[]> {
  try {
    const entries = await readdir(projectsDir(root), { withFileTypes: true })
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export async function readProjectFile(root: string, slug: string): Promise<ProjectFile> {
  return readJson<ProjectFile>(path.join(projectsDir(root), slug, 'quotes.json'), { quotes: [], hits: [] })
}
