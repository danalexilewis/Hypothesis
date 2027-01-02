import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { clinicalFindings } from './gate'
import type { ReferenceEntry } from './reference-graph'
import { decodeForGate, normalizeDoi } from './watch'

export type CrossrefCandidate = {
  key: string
  doi: string
  title: string
  authors: string
  year: string
  venue: string
  warnings: string[]
}

export function eligibleForCrossref(entry: Pick<ReferenceEntry, 'status' | 'text'>) {
  // Disputed identifiers also produce unresolved entries. Keep those for manual matching.
  return (
    entry.status === 'needs-matching' &&
    !/\b(?:10\.\d{4,9}\/|PMID\s*:?\s*\d|pubmed\.ncbi\.nlm\.nih\.gov\/\d)/i.test(entry.text)
  )
}

type Binding = { root: string; entry: string; sourceSha256: string }
type Selection = Binding & { expires: number; candidate: CrossrefCandidate }
type State = { selections: Map<string, Selection>; active: boolean; next: number }
const shared = globalThis as typeof globalThis & { hypothesisCrossref?: State }
const state: State = (shared.hypothesisCrossref ??= { selections: new Map(), active: false, next: 0 })

export function getCrossrefCandidate(root: string, entry: string, sourceSha256: string, key: string) {
  const saved = state.selections.get(key)
  if (
    saved &&
    saved.root === root &&
    saved.entry === entry &&
    saved.sourceSha256 === sourceSha256 &&
    saved.expires > Date.now()
  )
    return saved.candidate
}

const date = z.object({ 'date-parts': z.array(z.array(z.number().nullable())) }).nullish()
const updates = z.array(z.object({ type: z.string().optional(), label: z.string().optional() })).nullish()
const work = z.object({
  DOI: z.string(),
  title: z.array(z.string()),
  author: z
    .array(z.object({ name: z.string().optional(), given: z.string().optional(), family: z.string().optional() }))
    .nullish(),
  'container-title': z.array(z.string()).nullish(),
  issued: date,
  published: date,
  'published-online': date,
  'published-print': date,
  type: z.string().optional(),
  subtype: z.string().optional(),
  relation: z.record(z.string(), z.unknown()).nullish(),
  'updated-by': updates,
  'update-to': updates,
})

function warningsFor(record: z.infer<typeof work>) {
  const warnings = new Set<string>()
  const relations = Object.keys(record.relation ?? {})
  if (record.type === 'posted-content' || record.subtype === 'preprint' || relations.includes('is-preprint-of'))
    warnings.add('Posted content or preprint. Check the version.')
  if (relations.some((name) => /version|has-preprint/.test(name)))
    warnings.add('Crossref lists another version. Check which one was cited.')
  for (const field of ['updated-by', 'update-to'] as const) {
    for (const update of record[field] ?? []) {
      const retraction = /retract/i.test([update.type, update.label].join(' '))
      if (field === 'updated-by')
        warnings.add(retraction ? 'Crossref reports a retraction.' : 'Crossref reports an update to this work.')
      else warnings.add(retraction ? 'This is a retraction notice.' : 'This is an update to another work.')
    }
  }
  return [...warnings]
}

function candidateFor(value: unknown): CrossrefCandidate | undefined {
  const parsed = work.safeParse(value)
  if (!parsed.success) return
  const record = parsed.data
  const doi = normalizeDoi(record.DOI)
  const title = record.title[0]?.trim()
  if (!doi || !title || title.length > 1000) return
  const authors = (record.author ?? [])
    .map(({ name, given, family }) => name || [given, family].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ')
  const venue = record['container-title']?.[0] ?? ''
  const dates = [record.published, record.issued, record['published-print'], record['published-online']]
  const year = String(dates.map((d) => d?.['date-parts'][0]?.[0]).find((y) => y && /^\d{4}$/.test(String(y))) ?? '')
  if (clinicalFindings([doi, title, authors, venue, year].map(decodeForGate).join('\n')).length) return
  return { key: randomBytes(32).toString('hex'), doi, title, authors, venue, year, warnings: warningsFor(record) }
}

export async function searchCrossref(binding: Binding, query: string) {
  const busy = { items: [], message: 'Crossref search is busy. Wait a moment and try again.' }
  // Crossref's public search pool allows one concurrent request and one query per second.
  if (state.active) return busy
  state.active = true
  try {
    const delay = Math.min(1000, state.next - Date.now())
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    state.next = Date.now() + 1000
    const url = new URL('https://api.crossref.org/works')
    url.searchParams.set('query.bibliographic', query)
    url.searchParams.set('rows', '5')
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
    })
    if (response.status === 429) return busy
    if (!response.ok) throw Error()
    const { message } = z.object({ message: z.object({ items: z.array(z.unknown()) }) }).parse(await response.json())
    const items: CrossrefCandidate[] = []
    for (const [key, saved] of state.selections) if (saved.expires <= Date.now()) state.selections.delete(key)
    for (const value of message.items.slice(0, 5)) {
      const candidate = candidateFor(value)
      if (!candidate || items.some((item) => item.doi === candidate.doi)) continue
      items.push(candidate)
      state.selections.set(candidate.key, { ...binding, candidate, expires: Date.now() + 15 * 60_000 })
    }
    while (state.selections.size > 500) state.selections.delete(state.selections.keys().next().value!)
    return items.length
      ? { items }
      : { items, message: 'No DOI candidates found. Check the search fields and try again.' }
  } catch {
    return { items: [], message: 'Crossref search failed. Try again later.' }
  } finally {
    state.active = false
  }
}
