import { originalUrl } from './article-address'
import { articleLink } from './article-links'
import { readFile } from 'node:fs/promises'
import { parseFrontmatter } from './frontmatter'
import { readReferenceGraph, type ReferenceGraph, type ReferenceSpan, type ReferenceWork } from './reference-graph'
import { studyPages } from './source-text'
import { loadManifest } from './store'

// Agent-facing views of the extracted bibliography. They use only the derived
// graph: the researcher's own matches and review decisions stay out of MCP.
export type WorkSummary = {
  id: string
  title: string
  doi: string | null
  pmid: string | null
  articleLink: string | null
  originalUrl: string | null
  referenceIds: string[]
  cites: number
  citedBy: number
}

const fold = (text: string) => text.normalize('NFKC').toLowerCase()

function summaries(graph: ReferenceGraph) {
  const cites = new Map<string, Set<string>>()
  const citedBy = new Map<string, Set<string>>()
  const add = (map: Map<string, Set<string>>, key: string, value: string) => {
    const set = map.get(key)
    if (set) set.add(value)
    else map.set(key, new Set([value]))
  }
  for (const { citingWorkId, targetWorkId } of graph.references) {
    if (citingWorkId === targetWorkId) continue
    add(cites, citingWorkId, targetWorkId)
    add(citedBy, targetWorkId, citingWorkId)
  }
  return (work: ReferenceWork): WorkSummary => {
    const link = articleLink({ ...work, hash: work.id.startsWith('source:') ? work.id.slice(7) : undefined })
    return {
      id: work.id,
      title: work.title,
      doi: work.doi ?? null,
      pmid: work.pmid ?? null,
      articleLink: link,
      originalUrl: originalUrl(link),
      referenceIds: work.sourceIds,
      cites: cites.get(work.id)?.size ?? 0,
      citedBy: citedBy.get(work.id)?.size ?? 0,
    }
  }
}

export async function searchReferences(
  root: string,
  query: { q?: string; missing?: boolean; offset: number; limit: number },
) {
  const graph = await readReferenceGraph(root)
  const summarize = summaries(graph)
  const terms = fold(query.q ?? '')
    .split(/\s+/)
    .filter(Boolean)
  // A work is also found by the words other papers use to cite it.
  const cited = new Map<string, string[]>()
  if (terms.length)
    for (const { targetWorkId, text } of graph.references) {
      const texts = cited.get(targetWorkId)
      if (texts) texts.push(text)
      else cited.set(targetWorkId, [text])
    }
  const works = graph.works
    .filter((work) => {
      if (query.missing && work.sourceIds.length) return false
      const text = fold([work.title, work.doi, work.pmid, ...(cited.get(work.id) ?? [])].join('\n'))
      return terms.every((term) => text.includes(term))
    })
    .map(summarize)
    .sort((a, b) => b.citedBy - a.citedBy || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
  const end = query.offset + query.limit
  return {
    works: works.slice(query.offset, end),
    total: works.length,
    more: works.length > end,
    skipped: graph.skipped ?? 0,
  }
}

// The sentence around a citation marker, cut from the page without changing it.
function passage(page: string | undefined, span: ReferenceSpan): string | null {
  const end = span.start + span.length
  if (page?.slice(span.start, end) !== span.exact) return null
  const before = page.slice(Math.max(0, span.start - 400), span.start)
  const after = page.slice(end, end + 400)
  const starts = [...before.matchAll(/[.!?]\s+|\n\s*\n/g)].at(-1)
  const stops = /[.!?](?=\s|$)|\n\s*\n/.exec(after)
  return (
    before.slice(starts ? starts.index + starts[0].length : 0) +
    span.exact +
    after.slice(0, stops ? stops.index + 1 : undefined)
  ).trim()
}

async function pagesOf(root: string, ids: Set<string>) {
  const { documents } = await loadManifest(root)
  const pages = new Map<string, string>()
  for (const id of ids) {
    const doc = documents[id]
    const parsed = doc && parseFrontmatter(await readFile(doc.markdownPath, 'utf8').catch(() => ''))
    if (parsed) for (const { number, text } of studyPages(parsed.body, doc.method)) pages.set(`${id}:${number}`, text)
  }
  return pages
}

// One step in both directions, with the exact words that support each link.
export async function referenceLinks(root: string, id: string, offset: number, limit: number) {
  const graph = await readReferenceGraph(root)
  const works = new Map(graph.works.map((work) => [work.id, work]))
  const work = works.get(id) ?? graph.works.find((candidate) => candidate.sourceIds.includes(id))
  if (!work) return null
  const summarize = summaries(graph)
  const shown = (from: 'citingWorkId' | 'targetWorkId', to: 'citingWorkId' | 'targetWorkId') =>
    graph.references.filter((entry) => entry[from] === work.id && entry[to] !== work.id)
  const cites = shown('citingWorkId', 'targetWorkId')
  const citedBy = shown('targetWorkId', 'citingWorkId')
  const pages = await pagesOf(
    root,
    new Set([cites, citedBy].flatMap((all) => all.slice(offset, offset + limit).map((entry) => entry.sourceId))),
  )
  const links = (all: typeof cites, to: 'citingWorkId' | 'targetWorkId') => ({
    total: all.length,
    more: all.length > offset + limit,
    items: all.slice(offset, offset + limit).map((entry) => ({
      work: summarize(works.get(entry[to])!),
      matched: entry.status === 'matched',
      label: entry.label,
      entry: entry.text,
      page: entry.span.page,
      citedIn: entry.sourceId,
      mentions: entry.mentions.map((span) => ({
        page: span.page,
        marker: span.exact,
        passage: passage(pages.get(`${entry.sourceId}:${span.page}`), span),
      })),
    })),
  })
  return {
    work: summarize(work),
    cites: links(cites, 'targetWorkId'),
    citedBy: links(citedBy, 'citingWorkId'),
  }
}
