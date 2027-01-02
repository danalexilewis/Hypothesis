import { randomBytes } from 'node:crypto'
import { open } from 'node:fs/promises'
import type { Discovery } from './discoveries'
import { parseFrontmatter } from './frontmatter'
import { clinicalFindings } from './gate'
import { hypothesisRoot } from './paths'
import { loadManifest } from './store'
import { decodeForGate, lookupProvider, normalizeDoi, type ProviderPaper } from './watch'

type Provider = 'pubmed' | 'europepmc'
type Link = { kind: Provider; id: string; url: string }
type Paper = ProviderPaper & { kind: Provider; links: Link[] }
export type ResearchItem = Discovery &
  Paper & {
    matchedTitle: string[]
    matchedAbstract: string[]
    knownId?: string
  }

type Selection = Pick<ResearchItem, 'title' | 'url' | 'doi' | 'pmid' | 'source' | 'publishedAt'>
type Entry = { root: string; expires: number; selection: Selection }
const state = globalThis as typeof globalThis & { hypothesisResearch?: Map<string, Entry> }
const selections = (state.hypothesisResearch ??= new Map<string, Entry>())

// Approval must use provider metadata from this process, never identifiers supplied by a client.
export function getResearchItem(key: string): Selection | undefined {
  const entry = selections.get(key)
  if (entry && entry.root === hypothesisRoot() && entry.expires > Date.now()) return entry.selection
}

function remember(root: string, { title, url, doi, pmid, source, publishedAt }: Paper) {
  const key = randomBytes(32).toString('hex')
  selections.set(key, {
    root,
    expires: Date.now() + 15 * 60_000,
    selection: { title, url, doi, pmid, source, publishedAt },
  })
  while (selections.size > 500) selections.delete(selections.keys().next().value!)
  return key
}

type Identity = { doi?: string; pmid?: string }
function conflicts(a: Identity, b: Identity) {
  return Boolean((a.doi && b.doi && a.doi !== b.doi) || (a.pmid && b.pmid && a.pmid !== b.pmid))
}

function sharesId(a: Identity, b: Identity) {
  return Boolean((a.doi && a.doi === b.doi) || (a.pmid && a.pmid === b.pmid))
}

function combine(papers: Paper[]) {
  const groups: Paper[] = []
  // Consider complete records first so partial evidence cannot bridge conflicting versions.
  for (const paper of papers.sort((a, b) => Number(!!(b.doi && b.pmid)) - Number(!!(a.doi && a.pmid)))) {
    const matches = groups.filter((group) => sharesId(group, paper) && !conflicts(group, paper))
    if (matches.length !== 1) {
      groups.push(paper)
      continue
    }
    const group = matches[0]
    group.doi ??= paper.doi
    group.pmid ??= paper.pmid
    group.abstract ||= paper.abstract
    group.authors ||= paper.authors
    group.publishedAt ??= paper.publishedAt
    if (
      paper.url.startsWith('https://pmc.ncbi.nlm.nih.gov/') ||
      (paper.pmid && !group.url.startsWith('https://pmc.ncbi.nlm.nih.gov/'))
    )
      group.url = paper.url
    group.links.push(...paper.links)
  }
  return groups
}

// Read only a bounded header. Body DOI links can refer to other studies.
async function readCitation(file: string) {
  const handle = await open(file, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(32 * 1024))
    const header = buffer.toString('utf8', 0, bytesRead)
    if (!/^citation:/m.test(header)) return
    const citation = parseFrontmatter(header)?.data.citation
    if (!citation || typeof citation !== 'object') return
    const { url, pmid, doi } = citation as Record<string, unknown>
    if (typeof url !== 'string') return
    return {
      url,
      pmid:
        typeof pmid === 'string' && /^\d+$/.test(pmid)
          ? pmid
          : /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)\/?$/.exec(url)?.[1],
      doi: normalizeDoi(doi) ?? normalizeDoi(decodeForGate(url)),
    }
  } finally {
    await handle.close()
  }
}

async function knownPapers(root: string, papers: Paper[]) {
  const known = new Map<Paper, Set<string>>()
  if (!papers.length) return known
  const docs = Object.values((await loadManifest(root)).documents)
  for (let i = 0; i < docs.length; i += 16) {
    await Promise.all(
      docs.slice(i, i + 16).map(async (doc) => {
        if (!doc.pdfPath) return
        const citation = await readCitation(doc.markdownPath).catch(() => undefined)
        if (!citation) return
        const matches = papers.filter(
          (paper) =>
            !conflicts(paper, citation) &&
            (sharesId(paper, citation) ||
              paper.url === citation.url ||
              paper.links.some((link) => link.url === citation.url)),
        )
        if (matches.length !== 1) return
        const ids = known.get(matches[0]) ?? new Set<string>()
        ids.add(doc.id)
        known.set(matches[0], ids)
      }),
    )
  }
  return known
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

export async function research(q: string, providers: Provider[]) {
  for (const [key, entry] of selections) if (entry.expires <= Date.now()) selections.delete(key)
  const root = hypothesisRoot()
  const foundAt = new Date().toISOString()
  const errors: string[] = []
  const responses = await Promise.allSettled(
    providers.map((kind) => lookupProvider(kind, q, (input, init) => fetch(input, { ...init, cache: 'no-store' }))),
  )
  const papers = combine(
    responses.flatMap((response, index) => {
      const kind = providers[index]
      if (response.status === 'rejected') {
        errors.push(`${kind === 'pubmed' ? 'PubMed' : 'Europe PMC'} search failed. Try again.`)
        return []
      }
      return response.value.staged.flatMap((item) => {
        if (
          clinicalFindings(
            Object.values(item)
              .map((value) => decodeForGate(value ?? ''))
              .join('\n'),
          ).length
        )
          return []
        const { id } = item
        const url = kind === 'pubmed' ? item.url : `https://europepmc.org/article/${id.replace(':', '/')}`
        return [{ ...item, kind, links: [{ kind, id, url }] }]
      })
    }),
  )
  const known = await knownPapers(root, papers).catch(() => {
    errors.push('Could not check library availability.')
    return new Map<Paper, Set<string>>()
  })
  const phrase = words(q).join(' ')
  const terms = [...new Set(words(q))]
  const ranked = papers.map((paper) => {
    const title = words(paper.title)
    const titleTerms = new Set(title)
    const abstractTerms = new Set(words(paper.abstract ?? ''))
    const matchedTitle = terms.filter((term) => titleTerms.has(term))
    const matchedAbstract = terms.filter((term) => abstractTerms.has(term))
    const ids = known.get(paper)
    const item: ResearchItem = {
      ...paper,
      key: remember(root, paper),
      search: q,
      foundAt,
      matchedTitle,
      matchedAbstract,
      knownId: ids?.size === 1 ? [...ids][0] : undefined,
    }
    const exact = Number(!!phrase && ` ${title.join(' ')} `.includes(` ${phrase} `))
    const coverage = new Set([...matchedTitle, ...matchedAbstract]).size
    const date = Date.parse(item.publishedAt ?? '')
    return { item, exact, coverage, date: Number.isNaN(date) ? -Infinity : date }
  })
  ranked.sort((a, b) => b.exact - a.exact || b.coverage - a.coverage || b.date - a.date)
  return { items: ranked.map((row) => row.item), errors }
}
