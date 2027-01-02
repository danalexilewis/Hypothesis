import path from 'node:path'
import { z } from 'zod'
import { withLibraryMutation } from './library-mutation'
import { libraryDir, readJson, writeJson } from './paths'
import { readReferenceGraph, type ReferenceWork } from './reference-graph'
import { exactReference } from './reference-identity'
import { readTrails } from './reference-trails'
import { normalizeDoi } from './watch'

const workId = z
  .string()
  .refine((id) => (id.startsWith('doi:') ? normalizeDoi(id.slice(4)) === id.slice(4) : /^pmid:[1-9]\d{0,8}$/.test(id)))
const request = z.strictObject({ action: z.enum(['save', 'remove']), workId })
const item = z.strictObject({ workId, savedAt: z.iso.datetime() })
const saved = z.strictObject({ version: z.literal(1), items: z.array(item) })
type Item = z.infer<typeof item>
type Citation = Pick<ReferenceWork, 'doi' | 'pmid'>
const location = (root: string) => path.join(libraryDir(root), 'reference-access.json')

async function load(root: string) {
  return saved.parse(await readJson(location(root), { version: 1, items: [] })).items
}

function store(root: string, items: Item[]) {
  return writeJson(location(root), { version: 1, items }, 0o600)
}

function aliases({ doi, pmid }: Citation) {
  return [...(doi ? ['doi:' + doi] : []), ...(pmid ? ['pmid:' + pmid] : [])]
}

export async function readAccess(root: string, works: ReferenceWork[]): Promise<Map<string, string>> {
  const items = await load(root)
  const byId = new Map(items.map((entry) => [entry.workId, entry.savedAt]))
  const result = new Map<string, string>()
  for (const work of works) {
    if (work.sourceIds.length) continue
    for (const id of aliases(work)) {
      const date = byId.get(id)
      if (date) {
        result.set(work.id, date)
        break
      }
    }
  }
  return result
}

export async function changeAccess(root: string, input: unknown) {
  const { action, workId } = request.parse(input)
  return withLibraryMutation(root, async () => {
    const { trails } = await readTrails(root)
    const trail = trails.find(({ work }) => aliases(work).includes(workId))
    const items = await load(root)
    const ids = trail ? aliases(trail.work) : [workId]
    const rest = items.filter((entry) => !ids.includes(entry.workId))
    if (action === 'remove') {
      if (rest.length !== items.length) await store(root, rest)
      return { ok: true, savedAt: null }
    }
    if (trail?.state !== 'missing') throw Error('Reference changed')
    const prior = items.find((entry) => ids.includes(entry.workId))
    if (prior?.workId === trail.work.id && rest.length === items.length - 1) {
      return { ok: true, savedAt: prior.savedAt }
    }
    const savedAt = prior?.savedAt ?? new Date().toISOString()
    await store(root, [...rest, { workId: trail.work.id, savedAt }])
    return { ok: true, savedAt }
  })
}

// Called within the importer's library lock, after approval. An unavailable
// retry list must not turn an already committed import into a failed one.
export async function clearAccess(root: string, citation: Citation): Promise<void> {
  const identity = { doi: normalizeDoi(citation.doi), pmid: citation.pmid }
  if (!identity.doi && !identity.pmid) return
  const items = await load(root).catch(() => [])
  if (!items.length) return
  const ids = aliases(identity)
  if (ids.length === 1 && items.some((entry) => entry.workId.startsWith(identity.doi ? 'pmid:' : 'doi:'))) {
    const graph = await readReferenceGraph(root).catch(() => null)
    const work = graph && exactReference(identity, graph.works)
    if (work) ids.push(...aliases(work))
  }
  const rest = items.filter((entry) => !ids.includes(entry.workId))
  if (rest.length !== items.length) await store(root, rest).catch(() => undefined)
}
