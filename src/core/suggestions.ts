import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { readDiscoveries } from './discoveries'
import { clinicalFindings } from './gate'
import { withLibraryMutation } from './library-mutation'
import { readJson, sha256, writeJson } from './paths'
import { readReferenceGraph } from './reference-graph'
import { decodeForGate, emptyStamp, ingestionDir, normalizeDoi, safeFeedUrl, stampName } from './watch'

// The one thing an agent can add. A suggestion joins the staged findings the
// researcher already reviews. It is not a study and is never indexed.
export const MAX_WAITING = 100

const line = (max: number) => z.string().trim().min(1).max(max)
export const suggestionSchema = z
  .strictObject({
    title: line(1000),
    abstract: line(20_000),
    doi: z.string().max(300).optional(),
    pmid: z.string().regex(/^[1-9]\d{0,8}$/, 'A PMID is a number.').optional(),
    url: z.string().max(2048).optional(),
    journal: line(300).optional(),
    authors: line(1000).optional(),
    published: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, 'Use YYYY, YYYY-MM or YYYY-MM-DD.').optional(),
    reason: line(500).optional(),
  })
  .refine((item) => item.doi || item.pmid || item.url, 'Give a doi, a pmid or an https url.')
export const suggestionsSchema = z.strictObject({ items: z.array(suggestionSchema).min(1).max(10) })
type Suggestion = z.infer<typeof suggestionSchema>
type Outcome = { title: string; status: 'waiting for review' | 'already known' | 'in library' | 'refused'; detail?: string }

function address(item: Suggestion): string | null {
  if (item.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/`
  if (item.doi) {
    const doi = normalizeDoi(item.doi)
    return doi ? 'https://doi.org/' + encodeURIComponent(doi).replace('%2F', '/') : null
  }
  try {
    const url = new URL(item.url!)
    url.hash = ''
    return url.protocol === 'https:' && safeFeedUrl(url.href) ? url.href : null
  } catch {
    return null
  }
}

// Every staged URL, including those already rejected or added.
export async function stagedKeys(root: string): Promise<Set<string>> {
  const keys = new Set<string>()
  const runs = await readdir(ingestionDir(root), { withFileTypes: true }).catch(() => [])
  for (const run of runs) {
    if (!run.isDirectory()) continue
    const folder = path.join(ingestionDir(root), run.name)
    for (const search of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (!search.isDirectory()) continue
      try {
        const { items } = JSON.parse(await readFile(path.join(folder, search.name, 'items.json'), 'utf8'))
        for (const item of items) if (typeof item?.url === 'string') keys.add(sha256(item.url))
      } catch { /* An unfinished run has nothing to compare. */ }
    }
  }
  const { decisions } = await readJson<{ decisions: Record<string, unknown> }>(
    path.join(ingestionDir(root), 'review.json'), { decisions: {} })
  for (const key of Object.keys(decisions)) keys.add(key)
  return keys
}

export async function heldIdentifiers(root: string): Promise<Set<string | undefined>> {
  const { works } = await readReferenceGraph(root)
  return new Set(works.filter((work) => work.sourceIds.length).flatMap((work) => [work.doi, work.pmid]))
}

// Adds a run of findings. Hold the library lock.
export async function stageFindings(root: string, kind: 'agent' | 'link', items: object[], now = new Date()) {
  const at = now.toISOString()
  const folder = await emptyStamp(ingestionDir(root), stampName(now))
  const report = { id: kind, kind, ok: true, error: null, staged: items.length, undated: 0, outsideWindow: 0, titleSkipped: 0 }
  await writeJson(path.join(folder, kind, 'items.json'), { ...report, items })
  // Written last: a run without this file is ignored. latest.json still names the last search.
  await writeJson(path.join(folder, 'run.json'), { startedAt: at, finishedAt: at, searches: [report] })
}

export async function suggestAbstracts(root: string, input: unknown, now = new Date()): Promise<{ results: Outcome[] }> {
  const { items } = suggestionsSchema.parse(input)
  return withLibraryMutation(root, async () => {
    const known = await stagedKeys(root)
    const held = await heldIdentifiers(root)
    let waiting = (await readDiscoveries(root)).items.filter((item) => item.kind === 'agent').length
    const staged: object[] = []
    const results = items.map((item): Outcome => {
      // Nothing from a refused item is echoed or kept.
      if (clinicalFindings(Object.values(item).map(decodeForGate).join('\n')).length || clinicalFindings(Object.values(item).join('\n')).length)
        return { title: '', status: 'refused', detail: 'This looks like patient data. Only published studies can be suggested.' }
      const url = address(item)
      if (!url) return { title: item.title, status: 'refused', detail: 'Give a valid doi, pmid or https url without credentials.' }
      const key = sha256(url)
      if ((item.pmid && held.has(item.pmid)) || (item.doi && held.has(normalizeDoi(item.doi)))) return { title: item.title, status: 'in library' }
      if (known.has(key)) return { title: item.title, status: 'already known' }
      if (waiting >= MAX_WAITING)
        return { title: item.title, status: 'refused', detail: `${MAX_WAITING} suggestions are already waiting. Ask the person to review some first.` }
      known.add(key)
      waiting += 1
      staged.push({
        id: key.slice(0, 16),
        title: item.title,
        url,
        // The agent's citation details are shown as its claims. They never
        // become the source or date recorded with an approved study.
        publishedAt: null,
        summary: [item.authors, item.journal, item.published, item.reason && `Why: ${item.reason}`].filter(Boolean).join(' · '),
        abstract: item.abstract,
      })
      return { title: item.title, status: 'waiting for review' }
    })
    if (staged.length) {
      await stageFindings(root, 'agent', staged, now)
    }
    return { results }
  })
}
