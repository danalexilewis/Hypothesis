import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Nodes } from 'mdast'
import type { Citations, ChosenEvidence, Work } from './citation-types'

export const citationPrefix = '#hyp-cite-'
export const emptyCitations = (): Citations => ({ version: 1, style: 'author-year', works: [], targets: [] })

export function withEvidence(citations: Citations, chosen: ChosenEvidence): Citations {
  const { work, target } = chosen
  return {
    ...citations,
    works: citations.works.some(w => w.sourceSha256 === work.sourceSha256) ? citations.works : [...citations.works, work],
    targets: [...citations.targets, target],
  }
}

export function citationLabel(work: Work, style: Citations['style'], number: number) {
  if (style === 'numbered') return '[' + number + ']'
  const author = work.author?.trim()
  const surname = author?.includes(',') ? author.split(',')[0] : author?.split(/\s+/).at(-1)
  const title = work.title.length > 54 ? work.title.slice(0, 51).trimEnd() + '…' : work.title
  return '(' + (surname || title) + ', ' + (work.year || 'n.d.') + ')'
}

export function referenceText(work: Work) {
  const date = '(' + (work.year || 'n.d.') + ')'
  const title = work.title.trim()
  return (work.author ? work.author + ' ' + date + '. ' + title : title + ' ' + date) +
    (work.unverified ? ' · Check the original source' : '')
}

export function escapeMarkdown(text: string) {
  return text.replace(/[\\[\]*_\x60<>~]/g, '\\$&')
}

type LinkSpan = { start: number; end: number; id: string }
export function citationLinks(body: string): LinkSpan[] {
  const found: LinkSpan[] = []
  if (!body.includes(citationPrefix)) return found
  function walk(node: Nodes) {
    if (node.type === 'link' && node.url.startsWith(citationPrefix)) {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start != null && end != null) found.push({ start, end, id: node.url.slice(citationPrefix.length) })
    } else if ('children' in node) node.children.forEach(walk)
  }
  walk(fromMarkdown(body))
  return found
}

// A link identifies a destination. Its label and the bibliography are views of
// the current order of these destinations, never a way of recovering an ID.
export function formatCitations(body: string, citations: Citations) {
  const targets = new Map(citations.targets.map(item => [item.id, item]))
  const sources = new Map(citations.works.map(work => [work.sourceSha256, work]))
  const used = new Map<string, number>()
  const labels = new Map<string, string>()
  const works: Work[] = []
  const missing = new Set<string>()
  let result = '', offset = 0
  for (const link of citationLinks(body)) {
    const target = targets.get(link.id)
    const work = target && sources.get(target.sourceSha256)
    if (!work) {
      missing.add(link.id)
      continue
    }
    if (!used.has(work.sourceSha256)) used.set(work.sourceSha256, works.push(work))
    const label = citationLabel(work, citations.style, used.get(work.sourceSha256)!)
    labels.set(link.id, label)
    result += body.slice(offset, link.start) + '[' + escapeMarkdown(label) + '](' + citationPrefix + link.id + ')'
    offset = link.end
  }
  const active = { ...citations, works, targets: citations.targets.filter(t => labels.has(t.id)) }
  return { body: result + body.slice(offset), citations: active, labels, missing: [...missing] }
}

const referenceStart = '<!-- hypothesis:references -->'
const referenceEnd = '<!-- /hypothesis:references -->'

export function withReferences(body: string, citations: Citations) {
  if (!citations.works.length) return body
  const entries = citations.works.map((work, i) => {
    const number = citations.style === 'numbered' ? '\\[' + (i + 1) + '\\] ' : ''
    return number + escapeMarkdown(referenceText(work)) + (work.url ? ' <' + work.url + '>' : '')
  })
  return [body, referenceStart, '## References', ...entries, referenceEnd].join('\n\n')
}

export function withoutReferences(body: string) {
  const start = body.lastIndexOf('\n\n' + referenceStart + '\n\n## References\n\n')
  if (start < 0) return body
  const end = body.indexOf(referenceEnd, start)
  if (end < 0) return body
  return body.slice(0, start) + body.slice(end + referenceEnd.length)
}
