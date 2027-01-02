import path from 'node:path'
import { z } from 'zod'
import { libraryDir, readJson, writeJson } from './paths'
import { withLibraryMutation } from './library-mutation'
import { eligibleForCrossref, getCrossrefCandidate } from './crossref'
import { normalizeDoi } from './watch'
import { loadManifest } from './store'
import { readReferenceGraph, type ReferenceEntry, type ReferenceGraph, type ReferenceWork } from './reference-graph'

const matchSchema = z.object({
  entry: z.string(),
  sourceSha256: z.string(),
  target: z.string(),
  targetSha256: z.string(),
})
const binding = matchSchema.pick({ entry: true, sourceSha256: true })
const crossrefSchema = binding.extend({
  doi: z.string().refine((doi) => normalizeDoi(doi) === doi),
  title: z.string().min(1),
})
const crossrefRequest = z.union([
  binding.extend({ key: z.string().min(1) }).strict(),
  binding.extend({ undoDoi: z.string().min(1) }).strict(),
])
const savedSchema = z.object({
  version: z.literal(1),
  matches: z.array(matchSchema),
  crossref: z.array(crossrefSchema).default([]),
})
type Match = z.infer<typeof matchSchema>
type Entry = ReferenceEntry & { manual?: boolean; crossref?: string }
export type Trail = {
  work: ReferenceWork
  state: 'missing' | 'available' | 'unresolved'
  entries: Entry[]
  papers: number
  total: number
  mentions: number
}
const location = (root: string) => path.join(libraryDir(root), 'reference-matches.json')
async function readMatches(root: string) {
  return savedSchema.parse(await readJson(location(root), { version: 1, matches: [] }))
}

// Project only live decisions. A later import supplies its own title and source IDs.
function resolvedGraph(graph: ReferenceGraph, saved: z.infer<typeof savedSchema>) {
  if (!saved.crossref.length) return graph
  const decisions = new Map(saved.crossref.map((m) => [m.entry, m]))
  const works = new Map(graph.works.map((w) => [w.id, w]))
  const references = graph.references.map((entry): Entry => {
    const match = decisions.get(entry.id)
    if (!match || match.sourceSha256 !== entry.sourceSha256 || !eligibleForCrossref(entry)) return entry
    const id = 'doi:' + match.doi
    if (id === entry.citingWorkId) return entry
    if (!works.has(id)) works.set(id, { id, doi: match.doi, title: match.title, sourceIds: [] })
    works.delete(entry.targetWorkId)
    return { ...entry, status: 'matched', targetWorkId: id, crossref: match.doi }
  })
  return { ...graph, works: [...works.values()], references }
}

export async function resolvedWorks(root: string): Promise<ReferenceWork[]> {
  const [graph, saved] = await Promise.all([readReferenceGraph(root), readMatches(root)])
  return resolvedGraph(graph, saved).works
}

// Reapply local decisions only while both sides still identify the same source versions.
export function rankTrails(
  graph: ReferenceGraph,
  scope?: Set<string>,
  decisions: Match[] = [],
  hashes = new Map<string, string>(),
) {
  const works = new Map(graph.works.map((work) => [work.id, work]))
  const bySource = new Map(graph.works.flatMap((work) => work.sourceIds.map((id) => [id, work] as const)))
  const manual = new Map(decisions.map((match) => [match.entry, match]))
  const grouped = new Map<string, Entry[]>()
  const selected = new Set<string>()
  if (scope)
    for (const id of scope) {
      const work = bySource.get(id)
      if (work) selected.add(work.id)
    }
  for (const original of graph.references) {
    const decision = manual.get(original.id)
    const target =
      decision &&
      decision.sourceSha256 === original.sourceSha256 &&
      hashes.get(decision.target) === decision.targetSha256
        ? bySource.get(decision.target)
        : undefined
    const entry: Entry =
      target && original.status === 'needs-matching' && target.id !== original.citingWorkId
        ? { ...original, targetWorkId: target.id, status: 'matched', manual: true }
        : original
    if (entry.citingWorkId === entry.targetWorkId) continue
    const existing = grouped.get(entry.targetWorkId)
    if (existing) existing.push(entry)
    else grouped.set(entry.targetWorkId, [entry])
  }
  const trails: Trail[] = []
  for (const [id, all] of grouped) {
    const work = works.get(id)
    if (!work) continue
    const entries = scope ? all.filter((entry) => selected.has(entry.citingWorkId)) : all
    if (!entries.length) continue
    const seen = new Set<string>()
    const distinct = entries.map((entry) => ({
      ...entry,
      mentions: entry.mentions.filter((span) => {
        const key = JSON.stringify([entry.citingWorkId, span.page, span.start, span.length])
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }),
    }))
    trails.push({
      work,
      entries: distinct,
      state: entries.some((e) => e.status === 'needs-matching')
        ? 'unresolved'
        : work.sourceIds.length
          ? 'available'
          : 'missing',
      papers: new Set(entries.map((e) => e.citingWorkId)).size,
      total: new Set(all.map((e) => e.citingWorkId)).size,
      mentions: seen.size,
    })
  }
  return trails.sort((a, b) => b.papers - a.papers || b.total - a.total || a.work.title.localeCompare(b.work.title))
}

export async function readTrails(root: string, scope?: Set<string>) {
  const [original, saved, manifest] = await Promise.all([
    readReferenceGraph(root),
    readMatches(root),
    loadManifest(root),
  ])
  const hashes = new Map(Object.values(manifest.documents).map((doc) => [doc.id, doc.sourceSha256]))
  const graph = resolvedGraph(original, saved)
  const trails = rankTrails(graph, scope, saved.matches, hashes)
  return { trails, skipped: graph.skipped ?? 0, works: new Map(graph.works.map((work) => [work.id, work])), hashes }
}

export async function changeMatch(root: string, input: unknown) {
  const request = matchSchema.strict().parse(input)
  return withLibraryMutation(root, async () => {
    const graph = await readReferenceGraph(root)
    const entry = graph.references.find(
      (e) => e.id === request.entry && e.sourceSha256 === request.sourceSha256 && e.status === 'needs-matching',
    )
    if (!entry) throw Error('Reference changed')
    const saved = await readMatches(root)
    const current = saved.crossref.find((m) => m.entry === entry.id && m.sourceSha256 === entry.sourceSha256)
    if (current && 'doi:' + current.doi !== entry.citingWorkId) throw Error('Reference already matched')
    saved.crossref = saved.crossref.filter((m) => m !== current)
    const rest = saved.matches.filter((m) => m.entry !== entry.id)
    if (request.target) {
      const target = graph.works.find((w) => w.sourceIds.includes(request.target))
      const doc = (await loadManifest(root)).documents[request.target]
      if (!target || entry.citingWorkId === target.id || !doc || doc.sourceSha256 !== request.targetSha256)
        throw Error('Target changed')
      rest.push(request)
    }
    await writeJson(location(root), { ...saved, matches: rest }, 0o600)
  })
}

export async function changeCrossrefMatch(root: string, input: unknown) {
  const request = crossrefRequest.parse(input)
  return withLibraryMutation(root, async () => {
    const [graph, saved] = await Promise.all([readReferenceGraph(root), readMatches(root)])
    const entry = graph.references.find((e) => e.id === request.entry && e.sourceSha256 === request.sourceSha256)
    if (!entry || !eligibleForCrossref(entry)) throw Error('Reference changed')
    const current = saved.crossref.find((m) => m.entry === entry.id && m.sourceSha256 === entry.sourceSha256)
    if ('undoDoi' in request) {
      if (!current || current.doi !== request.undoDoi) throw Error('Match changed')
      saved.crossref = saved.crossref.filter((m) => m !== current)
      await writeJson(location(root), saved, 0o600)
      return { state: 'unresolved', workId: entry.targetWorkId } as const
    }

    if (current && 'doi:' + current.doi !== entry.citingWorkId) throw Error('Reference already matched')
    saved.crossref = saved.crossref.filter((m) => m !== current)
    const manual = saved.matches.find((m) => m.entry === entry.id && m.sourceSha256 === entry.sourceSha256)
    if (manual) {
      const target = graph.works.find((w) => w.sourceIds.includes(manual.target))
      if (
        target &&
        target.id !== entry.citingWorkId &&
        (await loadManifest(root)).documents[manual.target]?.sourceSha256 === manual.targetSha256
      )
        throw Error('Reference already matched')
      saved.matches = saved.matches.filter((m) => m !== manual)
    }
    const candidate = getCrossrefCandidate(root, entry.id, entry.sourceSha256, request.key)
    if (!candidate) throw Error('Candidate expired')
    const { doi, title } = candidate
    const workId = 'doi:' + doi
    if (workId === entry.citingWorkId) throw Error('Cannot cite the same work')
    const work = graph.works.find((w) => w.id === workId)
    saved.crossref.push(crossrefSchema.parse({ entry: entry.id, sourceSha256: entry.sourceSha256, doi, title }))
    await writeJson(location(root), saved, 0o600)
    return { state: work?.sourceIds.length ? 'available' : 'missing', workId } as const
  })
}
