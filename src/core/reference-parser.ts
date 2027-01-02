import { normalizeDoi } from './watch'

export type Span = { page: number; start: number; exact: string }
type Page = { number: number; text: string }
type Entry = { label: string; doi?: string; pmid?: string; text: string; span: Span; mentions: Span[] }

// Poppler may join the heading and the first entry into the preceding paragraph.
const heading =
  /(?:^[ \t]*(?:#{1,6}[ \t]+)?(?:\d+\.?[ \t]+)?|(?<=[.!?])[ \t]+)(?:references|bibliography|literature cited|works cited):?[ \t]*(?=$|\[\d+\]|\d+[.)][ \t])/im
const endHeading =
  /^[ \t]*(?:#{1,6} |(?:appendix|appendices|acknowledg[e]?ments?|supplementary (?:materials?|information)|author contributions|conflicts? of interest|funding)\b)/im
const entryStart = /(?:^[ \t]*|(?<=\s)(?=\[))(?:\[([1-9]\d{0,3})\]|([1-9]\d{0,3})[.)])(?=\s+\S)/gm
const marker = /(?<![\[!\\])\[\s*([1-9]\d{0,3}(?:\s*[-–—,;]\s*[1-9]\d{0,3})*)\s*\](?![\](\[])/g

function dois(text: string) {
  const result = new Set<string>()
  for (const match of text.matchAll(/\b10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+/g)) {
    let raw = match[0].replace(/[.;:]+$/, '')
    if (raw.endsWith(')') && raw.split(')').length > raw.split('(').length) raw = raw.slice(0, -1)
    const doi = normalizeDoi(raw)
    if (doi) result.add(doi)
  }
  return [...result]
}

function articleDoi(text: string) {
  // Never infer authorship from arbitrary DOI mentions in the prose.
  const front = text
    .split(/^(?:#+\s*)?(?:abstract|introduction)\b/im)[0]
    .split(/\r?\n/)
    .slice(0, 12)
  const metadata = front.filter((line) =>
    /^\s*(?:doi\s*:?\s*|https?:\/\/(?:dx\.)?doi\.org\/)?10\.\d{4,9}\//i.test(line),
  )
  const ids = dois(metadata.join('\n'))
  return ids.length === 1 ? ids[0] : undefined
}

function bibliography(page: number, text: string, offset: number) {
  const entries: Entry[] = []
  const labels = [...text.matchAll(entryStart)]
  for (const [i, match] of labels.entries()) {
    const start = match.index + match[0].search(/\S/)
    const exact = text.slice(start, labels[i + 1]?.index).trimEnd()
    const identifiers = dois(exact)
    const pmids = new Set<string>()
    for (const id of exact.matchAll(/\b(?:PMID\s*:?\s*|pubmed\.ncbi\.nlm\.nih\.gov\/)([1-9]\d{0,8})\b/gi))
      pmids.add(id[1])
    const entry: Entry = {
      label: match[1] ?? match[2],
      text: exact,
      span: { page, start: offset + start, exact },
      mentions: [],
    }
    if (identifiers.length <= 1 && pmids.size <= 1) {
      if (identifiers.length) entry.doi = identifiers[0]
      if (pmids.size) entry.pmid = [...pmids][0]
    }
    entries.push(entry)
  }
  return entries
}

function markerLabels(value: string) {
  const labels = new Set<string>()
  for (const item of value.split(/[,;]/)) {
    const [first, last = first, extra] = item.split(/[-–—]/).map(Number)
    if (extra || last < first || last - first > 100) return []
    for (let n = first; n <= last; n++) labels.add(String(n))
  }
  return labels
}

// When layout annotations are absent, suppress repeated marginal lines.
// Spaces preserve all offsets in the original page, including surrogate pairs.
function withoutHeaders(pages: Page[]) {
  const counts = new Map<string, number>()
  const margins = pages.map(({ text }) => {
    const lines = text.split('<!-- furniture -->', 1)[0].trim().split(/\r?\n/)
    if (lines.length < 2) return []
    const edges = [lines[0], lines[lines.length - 1]]
    for (const line of new Set(edges)) {
      if (!heading.test(line) && !/[.!?]$/.test(line)) counts.set(line, (counts.get(line) ?? 0) + 1)
    }
    return edges
  })
  return pages.map(({ number, text }, i) => {
    const [first, last] = margins[i]
    let content = text.split('<!-- furniture -->', 1)[0]
    if ((counts.get(first) ?? 0) > 1) {
      const end = content.indexOf(first) + first.length
      content = ' '.repeat(end) + content.slice(end)
    }
    if ((counts.get(last) ?? 0) > 1) content = content.slice(0, content.lastIndexOf(last))
    return { number, text: content }
  })
}

export function parseReferences(pages: Page[]): { ownDoi?: string; entries: Entry[] } {
  const entries: Entry[] = []
  const body: Page[] = []
  let inReferences = false
  for (const { number, text: content } of withoutHeaders(pages)) {
    const title = heading.exec(content)
    if (!inReferences) body.push({ number, text: content.slice(0, title?.index) })
    if (!title && !inReferences) continue
    inReferences = true
    const offset = title ? title.index + title[0].length : 0
    const section = content.slice(offset)
    const end = endHeading.exec(section)
    entries.push(...bibliography(number, section.slice(0, end?.index), offset))
    if (end) break
  }
  const ownDoi = articleDoi(body[0]?.text ?? '')
  const unique = new Map<string, Entry | null>()
  for (const entry of entries) unique.set(entry.label, unique.has(entry.label) ? null : entry)
  for (const { number, text } of body) {
    for (const match of text.matchAll(marker)) {
      const span = { page: number, start: match.index, exact: match[0] }
      for (const label of markerLabels(match[1])) unique.get(label)?.mentions.push(span)
    }
  }
  return { ownDoi, entries: entries.filter((entry) => !ownDoi || entry.doi !== ownDoi) }
}
