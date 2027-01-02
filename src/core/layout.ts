import type { AssembledPage } from './bbox'
import { plausibleTitle } from './title'

export type RegionKind =
  | 'title'
  | 'heading'
  | 'body'
  | 'table'
  | 'figure'
  | 'caption'
  | 'sidebar'
  | 'header'
  | 'footer'

export interface LayoutRegion {
  kind: RegionKind
  page: number
  text: string
  rows?: string[][]
  image?: string
}

export interface LayoutDocument {
  tool: string
  version: string
  title: string | null
  regions: LayoutRegion[]
  /** Pages with no usable text, kept as a picture of the whole page. */
  pageImages?: number[]
}

const FURNITURE = new Set<RegionKind>(['sidebar', 'header', 'footer'])

export function renderLayout(layout: LayoutDocument, pageCount: number): AssembledPage[] {
  const count = Math.max(pageCount, ...layout.regions.map((region) => region.page), 0)
  const pages: AssembledPage[] = []
  for (let number = 1; number <= count; number += 1) {
    const regions = layout.regions.filter((region) => region.page === number)
    pages.push({ number, text: renderPage(regions) })
  }
  return pages
}

function renderPage(regions: LayoutRegion[]): string {
  const body = regions.filter((region) => region.kind !== 'title' && !FURNITURE.has(region.kind))
  const furniture = regions.filter((region) => FURNITURE.has(region.kind))
  const parts = body.map(renderRegion).filter(Boolean)
  const parked = furniture.map((region) => region.text.trim()).filter(Boolean)
  if (parked.length === 0) return parts.join('\n\n')
  return `${parts.join('\n\n')}\n\n<!-- furniture -->\n\n${parked.join('\n\n')}`.trim()
}

function renderRegion(region: LayoutRegion): string {
  if (region.kind === 'heading') {
    const text = region.text.trim()
    return text ? `### ${text}` : ''
  }
  if (region.kind === 'table') return renderTable(region.rows ?? [])
  if (region.kind === 'figure') {
    const caption = region.text.trim()
    const image = region.image ? `![](${region.image})` : ''
    return [caption, image].filter(Boolean).join('\n\n')
  }
  if (region.kind === 'caption') return region.text.trim()
  return region.text.trim()
}

function renderTable(rows: string[][]): string {
  const filled = rows.filter((row) => row.some((cell) => cell.trim()))
  if (filled.length === 0) return ''
  const width = Math.max(...filled.map((row) => row.length))
  const line = (row: string[]) => {
    const cells = row.map(escapeCell)
    while (cells.length < width) cells.push('')
    return `| ${cells.join(' | ')} |`
  }
  const rule = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`
  return [line(filled[0]), rule, ...filled.slice(1).map(line)].join('\n')
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

const PDFINFO_LABELS = new Set(
  [
    'title',
    'subject',
    'keywords',
    'author',
    'creator',
    'producer',
    'creationdate',
    'moddate',
    'custom metadata',
    'metadata stream',
    'tagged',
    'userproperties',
    'suspects',
    'form',
    'javascript',
    'pages',
    'encrypted',
    'page size',
    'page rot',
    'file size',
    'optimized',
    'pdf version',
  ].map((label) => label.toLowerCase()),
)

export function usablePdfTitle(title: string | null | undefined): string | null {
  if (!title) return null
  const trimmed = title.trim()
  if (!trimmed || trimmed.toLowerCase() === 'untitled') return null
  const label = trimmed.replace(/:$/, '').trim().toLowerCase()
  if (PDFINFO_LABELS.has(label)) return null
  return trimmed
}

export function studyTitle(input: {
  layout: LayoutDocument
  pdfTitle: string | null
  fileName: string
}): string {
  // The library names approved copies by digest, which is no title.
  // No guess from body text: an affiliation or byline would pass for a title.
  return proposedTitle(input) ?? (/^[a-f0-9]{64}\.pdf$/.test(input.fileName) ? 'Untitled paper' : input.fileName)
}

/** The first candidate that names a work, or null when the PDF offers none. */
export function proposedTitle(input: { layout: LayoutDocument; pdfTitle: string | null }): string | null {
  const firstPage = input.layout.regions.filter((region) => region.page === 1)
  const candidates = [
    ...input.layout.regions.filter((region) => region.kind === 'title').map((region) => region.text.replace(/\s+/g, ' ')),
    input.layout.title,
    usablePdfTitle(input.pdfTitle),
    // Journals often set the article title as a heading under a section label.
    ...firstPage.filter((region) => region.kind === 'heading').map((region) => region.text.replace(/\s+/g, ' ')),
  ]
  for (const candidate of candidates) {
    const title = plausibleTitle(clip(candidate))
    if (title) return title
  }
  return null
}

function clip(value: string | null | undefined): string | null {
  if (!value) return null
  const line = value.trim().split('\n')[0]?.trim() ?? ''
  if (!line) return null
  return line.length > 180 ? `${line.slice(0, 177)}...` : line
}

/**
 * True when every word of the fragment is in the Poppler text of that page.
 * Order may change. A line-break hyphen may be joined. A word that Poppler never saw is rejected.
 */
export function textLayerContains(poppler: string, fragment: string): boolean {
  return containsWords(wordBag(poppler), fragment)
}

function containsWords(source: Set<string>, fragment: string): boolean {
  const needed = tokenize(fragment)
  if (needed.length === 0) return true
  return needed.every((word) => source.has(word))
}

export function publisherFragments(pageText: string): string[] {
  const [body, furniture = ''] = pageText.split('<!-- furniture -->')
  const fragments: string[] = []
  for (const block of body.split(/\n\n+/)) {
    const trimmed = block.trim()
    if (!trimmed || trimmed.startsWith('![](')) continue
    if (trimmed.startsWith('|')) {
      for (const row of trimmed.split('\n')) {
        if (isRule(row)) continue
        for (const cell of row.split(CELL_BOUNDARY)) {
          const value = cell.trim().replace(/\\\|/g, '|')
          if (value) fragments.push(value)
        }
      }
      continue
    }
    fragments.push(trimmed.replace(/^###\s+/, ''))
  }
  const parked = furniture.trim()
  if (parked) fragments.push(parked)
  return fragments
}

const CELL_BOUNDARY = /(?<!\\)\|/

function isRule(row: string): boolean {
  const cells = row.split(CELL_BOUNDARY).map((cell) => cell.trim()).filter(Boolean)
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))
}

function wordBag(poppler: string): Set<string> {
  const tokens = tokenize(poppler)
  const bag = new Set(tokens)
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const current = tokens[index]
    const next = tokens[index + 1]
    if (current?.endsWith('-') && next && /^[a-z]/.test(next)) bag.add(`${current.slice(0, -1)}${next}`)
  }
  return bag
}

function tokenize(value: string): string[] {
  return value
    .normalize('NFKC')
    .split(/\s+/)
    .map((token) => token.replace(/^[^\p{L}\p{N}]+|[.,;:!?)]+$/gu, ''))
    .filter((token) => token.length > 0)
}

export interface TextLayerMiss {
  page: number
  fragment: string
}

export function missesAgainstTextLayer(pages: AssembledPage[], poppler: AssembledPage[]): TextLayerMiss[] {
  const byNumber = new Map(poppler.map((page) => [page.number, page.text]))
  const misses: TextLayerMiss[] = []
  for (const page of pages) {
    const source = wordBag(byNumber.get(page.number) ?? '')
    for (const fragment of publisherFragments(page.text)) {
      if (!containsWords(source, fragment)) misses.push({ page: page.number, fragment: fragment.slice(0, 180) })
    }
  }
  return misses
}

/**
 * Remove fragments whose words are not in the Poppler text of that page.
 * The scrambled text is recorded and is not replaced by a model.
 */
export function retainTextLayer(page: string, poppler: string): { text: string; dropped: string[] } {
  const source = wordBag(poppler)
  const markerAt = page.indexOf('<!-- furniture -->')
  const body = markerAt < 0 ? page : page.slice(0, markerAt)
  const furniture = markerAt < 0 ? '' : page.slice(markerAt + '<!-- furniture -->'.length).trim()
  const dropped: string[] = []
  const kept: string[] = []
  for (const block of body.split(/\n\n+/)) {
    const trimmed = block.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('![](')) {
      kept.push(trimmed)
      continue
    }
    if (trimmed.startsWith('|')) {
      const table = filterTable(trimmed, source, dropped)
      if (table) kept.push(table)
      continue
    }
    const words = trimmed.replace(/^###\s+/, '')
    if (!containsWords(source, words)) {
      dropped.push(words.slice(0, 180))
      continue
    }
    kept.push(trimmed)
  }
  let text = kept.join('\n\n')
  if (furniture) {
    if (containsWords(source, furniture)) text = `${text}\n\n<!-- furniture -->\n\n${furniture}`.trim()
    else dropped.push(furniture.slice(0, 180))
  }
  return { text, dropped }
}

function filterTable(block: string, source: Set<string>, dropped: string[]): string {
  const lines = block.split('\n').map((line) => {
    if (isRule(line)) return line
    const cells = line.split(CELL_BOUNDARY)
    const next = cells.map((cell, index) => {
      if (index === 0 || index === cells.length - 1) return cell
      const value = cell.trim().replace(/\\\|/g, '|')
      if (!value || containsWords(source, value)) return cell
      dropped.push(value.slice(0, 180))
      return ' '
    })
    return next.join('|')
  })
  const hasValue = lines.some((line) => !isRule(line) && line.split(CELL_BOUNDARY).some((cell) => cell.trim()))
  return hasValue ? lines.join('\n') : ''
}
