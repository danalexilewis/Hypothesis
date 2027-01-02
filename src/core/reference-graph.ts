import { randomUUID } from 'node:crypto'
import { rename, rm, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { parseFrontmatter, type ApprovedCitation } from './frontmatter'
import { libraryDir, manifestPath, readJson, sha256, writeJson } from './paths'
import { parseReferences, type Span } from './reference-parser'
import { matchesSourceText } from './source-integrity'
import { studyPages } from './source-text'
import type { Manifest, ManifestDocument } from './types'
import { decodeForGate, normalizeDoi } from './watch'

type Identity = { doi?: string; pmid?: string }
export type ReferenceSpan = Span & { length: number; textSha256: string }
export type ReferenceWork = Identity & { id: string; title: string; sourceIds: string[] }
export interface ReferenceEntry {
  id: string
  sourceId: string
  sourceSha256: string
  citingWorkId: string
  targetWorkId: string
  status: 'matched' | 'needs-matching'
  label: string
  text: string
  span: ReferenceSpan
  mentions: ReferenceSpan[]
}
export interface ReferenceGraph {
  version: 1
  skipped?: number
  works: ReferenceWork[]
  references: ReferenceEntry[]
}

type Paper = Identity & {
  doc: ManifestDocument
  disputed?: string[]
  entries: ReturnType<typeof parseReferences>['entries']
}

function evidence(span: Span): ReferenceSpan {
  return { ...span, length: span.exact.length, textSha256: sha256(span.exact) }
}

// Accept DOI/PMID bridges only when the association is one-to-one in both
// directions. Never resolve a disputed identifier by input order or title.
function identities(papers: Paper[]) {
  const byDoi = new Map<string, string>()
  const byPmid = new Map<string, string>()
  function record(map: Map<string, string>, key: string, value: string) {
    map.set(key, !map.has(key) || map.get(key) === value ? value : '')
  }
  for (const paper of papers) {
    for (const id of paper.disputed ?? []) {
      if (id.startsWith('10.')) byDoi.set(id, '')
      else byPmid.set(id, '')
    }
    for (const { doi, pmid } of [paper, ...paper.entries]) {
      if (doi && pmid) {
        record(byDoi, doi, pmid)
        record(byPmid, pmid, doi)
      }
    }
  }
  return ({ doi, pmid }: Identity) => {
    doi ??= pmid && byPmid.get(pmid)
    pmid ??= doi && byDoi.get(doi)
    if (doi === '' || pmid === '' || (!doi && !pmid)) return
    if (doi && pmid && (byPmid.get(pmid) !== doi || byDoi.get(doi) !== pmid)) return
    return { id: doi ? 'doi:' + doi : 'pmid:' + pmid, doi, pmid }
  }
}

// Identical bytes may have been approved once locally and once via a
// provider. Combine their metadata before resolving other versions.
function combineCopies(papers: Paper[]) {
  const copies = new Map<string, Paper[]>()
  for (const paper of papers) {
    const key = paper.doc.sourceSha256
    const group = copies.get(key)
    if (group) group.push(paper)
    else copies.set(key, [paper])
  }
  return [...copies.values()].map((group) => {
    const dois = new Set(group.flatMap((p) => (p.doi ? [p.doi] : [])))
    const pmids = new Set(group.flatMap((p) => (p.pmid ? [p.pmid] : [])))
    const disputed = group.flatMap((p) => p.disputed ?? [])
    if (disputed.length || dois.size > 1 || pmids.size > 1) {
      disputed.push(...dois, ...pmids)
      dois.clear()
      pmids.clear()
    }
    return {
      doc: group[0].doc,
      entries: group[0].entries,
      sourceIds: group.map((p) => p.doc.id),
      doi: [...dois][0],
      pmid: [...pmids][0],
      disputed,
    }
  })
}

function assemble(papers: Paper[]): ReferenceGraph {
  const works = new Map<string, ReferenceWork>()
  const references: ReferenceEntry[] = []
  const representatives = new Map<string, Paper>()
  // Prefer a copy with a usable bibliography. Break ties by source ID.
  papers.sort((a, b) => b.entries.length - a.entries.length || a.doc.id.localeCompare(b.doc.id))
  const sources = combineCopies(papers)
  const resolve = identities(sources)
  for (const paper of sources) {
    const { doc } = paper
    const identity = resolve(paper) ?? { id: 'source:' + doc.sourceSha256 }
    const work = works.get(identity.id) ?? { ...identity, title: doc.title, sourceIds: [] as string[] }
    work.sourceIds.push(...paper.sourceIds)
    works.set(work.id, work)
    if (!representatives.has(work.id)) representatives.set(work.id, paper)
  }

  for (const [citingWorkId, { doc, entries }] of representatives) {
    const seen = new Set<string>()
    for (const entry of entries) {
      const identity = resolve(entry)
      if (identity?.id === citingWorkId) continue
      const id = sha256(JSON.stringify([doc.sourceSha256, entry.span]))
      const targetWorkId = identity?.id ?? 'unmatched:' + id
      if (!works.has(targetWorkId)) {
        works.set(targetWorkId, { ...identity, id: targetWorkId, title: entry.text, sourceIds: [] })
      }
      const mentions = entry.mentions.filter(({ page, start }) => {
        const key = JSON.stringify([targetWorkId, page, start])
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      references.push({
        id,
        sourceId: doc.id,
        sourceSha256: doc.sourceSha256,
        citingWorkId,
        targetWorkId,
        status: identity ? 'matched' : 'needs-matching',
        label: entry.label,
        text: entry.text,
        span: evidence(entry.span),
        mentions: mentions.map(evidence),
      })
    }
  }
  return { version: 1, works: [...works.values()], references }
}

async function fingerprint(docs: ManifestDocument[]) {
  const stamps = []
  for (let i = 0; i < docs.length; i += 32) {
    stamps.push(
      ...(await Promise.all(
        docs.slice(i, i + 32).map(async (doc) => {
          const info = await stat(doc.markdownPath).catch(() => null)
          return info && [info.size, info.mtimeMs, info.ctimeMs]
        }),
      )),
    )
  }
  return sha256(JSON.stringify([2, docs, stamps]))
}

type CachedGraph = ReferenceGraph & { fingerprint: string; checksum: string }

// Share one pass over the projections with the original graph builder. On a
// read, backfill an older library or a missing cache without changing sources.
export async function referenceGraphForManifest(
  root: string,
  manifest: Manifest,
  visit?: (doc: ManifestDocument, links: unknown[], ownDoi?: string) => void,
): Promise<ReferenceGraph> {
  const file = path.join(libraryDir(root), 'reference-graph.json')
  const docs = Object.values(manifest.documents)
  const key = await fingerprint(docs)
  if (!visit) {
    const cached = await readJson<CachedGraph | null>(file, null).catch(() => null)
    if (cached?.version === 1 && cached.fingerprint === key) {
      const { version, works, references, skipped } = cached
      const graph = { version, works, references, skipped }
      if (cached.checksum === sha256(JSON.stringify(graph))) return graph
    }
  }

  const papers: Paper[] = []
  for (const doc of docs) {
    const parsed = await readFile(doc.markdownPath, 'utf8')
      .then(parseFrontmatter)
      .catch(() => null)
    const links = Array.isArray(parsed?.data.links) ? parsed.data.links : []
    if (!parsed || doc.method.startsWith('shared-') || !matchesSourceText(parsed, doc.method, doc.sourceSha256)) {
      visit?.(doc, links)
      continue
    }
    const { ownDoi, entries } = parseReferences(studyPages(parsed.body, doc.method))
    const citation = parsed.data.citation as ApprovedCitation | undefined
    const url = typeof citation?.url === 'string' ? citation.url : ''
    const approved = normalizeDoi(citation?.doi) ?? normalizeDoi(decodeForGate(url))
    const pmid =
      typeof citation?.pmid === 'string' && /^[1-9]\d{0,8}$/.test(citation.pmid)
        ? citation.pmid
        : /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/([1-9]\d{0,8})\/?$/.exec(url)?.[1]
    const disputed = approved && ownDoi && approved !== ownDoi ? [approved, ownDoi, ...(pmid ? [pmid] : [])] : undefined
    const doi = approved ?? ownDoi
    visit?.(doc, links, ownDoi ?? approved)
    papers.push({
      doc,
      ...(disputed ? { disputed } : { doi, pmid }),
      entries: entries.filter((entry) => !(doi && doi === entry.doi) && !(pmid && pmid === entry.pmid)),
    })
  }
  const graph = { ...assemble(papers), skipped: docs.length - papers.length }
  // A read-only or temporarily busy cache must not block imports or reading.
  // Concurrent page requests in the same process can backfill at once.
  const pending = file + '.' + randomUUID()
  try {
    await writeJson(pending, { ...graph, fingerprint: key, checksum: sha256(JSON.stringify(graph)) }, 0o600)
    await rename(pending, file)
  } catch {
    await rm(pending, { force: true }).catch(() => undefined)
  }
  return graph
}

export async function readReferenceGraph(root: string): Promise<ReferenceGraph> {
  const manifest = await readJson<Manifest>(manifestPath(root), { version: 1, documents: {} })
  return referenceGraphForManifest(root, manifest)
}
