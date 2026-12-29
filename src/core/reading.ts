import type { Highlight } from './notes'

export type Page = { number: number; text: string }
export type Selection = { page: number; start: number; exact: string }
export type Passage = Omit<Highlight, 'title'>
export type PrivateHighlight = Passage & { annotation: string }
export type ReadingHighlight = PrivateHighlight & {
  notes: { href: string; title: string; number: number }[]
  saved: boolean
}

export function passageKey(p: Selection) {
  return p.page + '-' + p.start + '-' + p.exact.length
}

export function samePassage(a: Passage, b: Passage) {
  return a.referenceId === b.referenceId && a.sourceSha256 === b.sourceSha256 &&
    a.page === b.page && a.start === b.start && a.exact === b.exact
}

export function readingOrder(a: Selection, b: Selection) {
  return a.page - b.page || a.start - b.start || a.exact.length - b.exact.length
}

export type TextBlock = {
  start: number
  text: string
  heading: boolean
  location: string
}

// All positions are UTF-16 offsets in the original page text. Never derive them
// from a rendered paragraph, a search snippet or a normalised copy of the file.
export function textBlocks(page: Page, unpaged: boolean): TextBlock[] {
  const blocks: TextBlock[] = []
  const headings = new Map<string, number>()
  const parents: string[] = []
  let section = ''
  let paragraph = 0
  let first = -1
  let end = 0
  const addParagraph = () => {
    if (first < 0) return
    const location = unpaged
      ? [section, 'Paragraph ' + ++paragraph].filter(Boolean).join(' · ')
      : 'Page ' + page.number
    blocks.push({ start: first, text: page.text.slice(first, end), heading: false, location })
    first = -1
  }
  for (const line of page.text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
    const raw = line[0].replace(/[\r\n]+$/, '')
    const heading = /^(#{1,6})[ \t]+(\S.*)$/.exec(raw)
    if (heading || !raw.trim()) addParagraph()
    if (heading) {
      const depth = heading[1].length
      parents.length = depth - 1
      parents.push(heading[2].trim())
      const name = parents.filter(Boolean).join(' › ')
      const n = (headings.get(name) ?? 0) + 1
      headings.set(name, n)
      section = name + (n === 1 ? '' : ' (' + n + ')')
      paragraph = 0
      blocks.push({
        start: line.index + raw.length - heading[2].length,
        text: heading[2], heading: true, location: unpaged ? section : 'Page ' + page.number,
      })
    } else if (raw.trim()) {
      if (first < 0) first = line.index
      end = line.index + raw.length
    }
  }
  addParagraph()
  return blocks
}

export function passageLocation(blocks: TextBlock[], start: number) {
  return blocks.findLast(block => block.start <= start)?.location ?? 'Document'
}
