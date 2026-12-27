import type { AssembledPage } from './bbox'
import { locateQuote } from './highlight'
import { missesAgainstTextLayer, textLayerContains, type TextLayerMiss } from './layout'

export interface ScoreRow {
  id: number
  name: string
  pass: boolean
  detail: string
}

const TAO = 'Thyroid associated ophthalmopathy (TAO) is an autoimmune inflammatory disorder'
const ASYMMETRIC = 'we review the available literature on asymmetric GO'
const HPT = 'Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex'
const FIGURE = 'Figure 1. Schematic representation of thyroid eye disease pathophysiology'
const MASTHEAD = /Jerome M\s*\.?\s*Hershman/

export interface PaperScore {
  file: string
  rows: ScoreRow[]
  misses: TextLayerMiss[]
}

/**
 * Score the pages this paper owns. A row is omitted when the paper is not
 * part of that criterion. Row 12 is this paper's contribution: misses on the
 * pages named by criteria 1–7.
 */
export function scorePaper(input: {
  file: string
  pages: AssembledPage[]
  poppler: AssembledPage[]
  title: string
  pngPaths: string[]
}): PaperScore {
  const text = (number: number) => input.pages.find((page) => page.number === number)?.text ?? ''
  const rows: ScoreRow[] = []
  const watched: number[] = []

  if (input.file === 'ata-clinthy-2004.pdf') {
    const page = text(3)
    watched.push(3)
    const sentence = page.includes('frequency of hyperthyroidism and hypothyroidism are rare')
    const broken = /hyperthy-\s*During this interval/.test(page)
    rows.push({
      id: 1,
      name: 'ATA 2004 column sentence',
      pass: sentence && !broken,
      detail: sentence ? (broken ? 'hyphen still meets During this interval' : 'sentence is intact') : 'sentence missing',
    })
    const cells = tableCells(page)
    const hasPrevalence = cells.some((cell) => cell.includes('0.51%'))
    const hasHypothy = cells.some((cell) => cell.includes('2.18%'))
    const prose = proseBlocks(page).some((block) => block.includes('0.51%') || block.includes('2.18%'))
    rows.push({
      id: 2,
      name: 'ATA 2004 table cells',
      pass: hasPrevalence && hasHypothy && !prose,
      detail: `cells 0.51% ${hasPrevalence}, 2.18% ${hasHypothy}, prose ${prose}`,
    })
  }

  if (input.file === 'ata-clinthy-2013.pdf') {
    const page = text(2)
    watched.push(2)
    const extract = page.includes('Desiccated Thyroid Extract')
    const marker = page.indexOf('<!-- furniture -->')
    const body = marker < 0 ? page : page.slice(0, marker)
    const nameInBody = MASTHEAD.test(body)
    rows.push({
      id: 3,
      name: 'ATA 2013 masthead',
      pass: extract && !nameInBody,
      detail: extract ? (nameInBody ? 'Jerome M. Hershman is in the body' : 'name is outside the body') : 'Desiccated Thyroid Extract missing',
    })
  }

  if (input.file === 'scielo-hypothy-guidelines-2013.pdf') {
    const page = text(1)
    watched.push(1)
    const word = /\bliterature\b/.test(page)
    const between = spanBetween(page, 'available', 'literature')
    const hospital = between?.includes('Cesar Milstein Hospital') ?? false
    rows.push({
      id: 4,
      name: 'SciELO affiliation',
      pass: word && between != null && !hospital,
      detail: !word ? 'literature missing' : hospital ? 'hospital sits in the gap' : between == null ? 'available does not precede literature' : 'literature is one word',
    })
  }

  if (input.file === 'plos-tao-2017.pdf') {
    const first = text(1)
    const second = text(2)
    watched.push(1, 2)
    const incidence = first.includes('incidence of TAO')
    const between = spanBetween(first, 'highest', 'incidence')
    const copyright = between != null && /copyright/i.test(between)
    rows.push({
      id: 5,
      name: 'PLOS citation box',
      pass: incidence && between != null && !copyright,
      detail: !incidence ? 'incidence of TAO missing' : copyright ? 'copyright sits between highest and incidence' : between == null ? 'highest does not precede incidence' : 'incidence is clear of the copyright line',
    })
    rows.push({
      id: 6,
      name: 'PLOS introduction',
      pass: second.includes(TAO),
      detail: second.includes(TAO) ? 'sentence unchanged' : 'sentence missing',
    })
    const found = locateQuote(second, { type: 'TextQuoteSelector', exact: TAO, prefix: '', suffix: '' })
    const corrupt = `${TAO.slice(0, -1)}x`
    const missed = locateQuote(second, { type: 'TextQuoteSelector', exact: corrupt, prefix: '', suffix: '' })
    rows.push({
      id: 11,
      name: 'exact quote',
      pass: found.found && !missed.found,
      detail: found.found ? 'quote found, corruption rejected' : 'quote not found',
    })
  }

  if (input.file === 'frontiers-asymmetric-graves-2020.pdf') {
    const page = text(2)
    watched.push(2)
    rows.push({
      id: 7,
      name: 'Frontiers review sentence',
      pass: page.includes(ASYMMETRIC),
      detail: page.includes(ASYMMETRIC) ? 'sentence unchanged' : 'sentence missing',
    })
  }

  if (input.file === 'mdpi-thyroid-eye-2024.pdf') {
    const captionPage = input.pages.find((page) => page.text.includes(FIGURE))
    const image = captionPage ? /!\[\]\((figures\/p\d+-\d+\.png)\)/.exec(captionPage.text)?.[1] : undefined
    const png = image != null && input.pngPaths.includes(image)
    const invented = captionPage != null && !textLayerContains(popplerOf(input.poppler, captionPage.number), FIGURE)
    rows.push({
      id: 8,
      name: 'MDPI figure',
      pass: captionPage != null && png && !invented,
      detail: captionPage == null ? 'Figure 1 caption missing' : `${image ?? 'no image'} on page ${captionPage.number}, png ${png}`,
    })
  }

  if (input.file === 'arxiv-ifac-thyroid-2026.pdf') {
    const page = text(1)
    const same = page.split('\n').some((line) => line.includes('Abstract:') && line.toLowerCase().includes('medication'))
    rows.push({
      id: 9,
      name: 'IFAC abstract line',
      pass: page.includes('Abstract:') && !same,
      detail: !page.includes('Abstract:') ? 'Abstract: missing' : same ? 'Abstract and medication share a line' : 'Abstract is on its own line',
    })
  }

  if (input.file === 'arxiv-hpt-setpoint-2023.pdf') {
    rows.push({
      id: 10,
      name: 'HPT title',
      pass: input.title === HPT,
      detail: input.title || '(empty)',
    })
  }

  const relevant = input.pages.filter((page) => watched.includes(page.number))
  const misses = missesAgainstTextLayer(relevant, input.poppler)
  return { file: input.file, rows, misses }
}

export function textLayerRow(misses: TextLayerMiss[]): ScoreRow {
  return {
    id: 12,
    name: 'text layer words',
    pass: misses.length === 0,
    detail: misses.length === 0 ? 'every fragment is in the Poppler word bag' : `${misses.length} fragment(s) are not in the Poppler word bag`,
  }
}

function tableCells(page: string): string[] {
  const cells: string[] = []
  for (const block of page.split(/\n\n+/)) {
    if (!block.trim().startsWith('|')) continue
    for (const line of block.split('\n')) {
      if (!/[A-Za-z0-9]/.test(line)) continue
      for (const cell of line.split('|')) {
        const value = cell.trim()
        if (value && value !== '---') cells.push(value)
      }
    }
  }
  return cells
}

function proseBlocks(page: string): string[] {
  const body = page.split('<!-- furniture -->')[0] ?? page
  return body
    .split(/\n\n+/)
    .map((block) => block.trim())
    .filter((block) => block && !block.startsWith('|') && !block.startsWith('![](') && !block.startsWith('###'))
}

function spanBetween(text: string, start: string, end: string): string | null {
  const from = text.indexOf(start)
  if (from < 0) return null
  const to = text.indexOf(end, from + start.length)
  if (to < 0) return null
  return text.slice(from, to)
}

function popplerOf(pages: AssembledPage[], number: number): string {
  return pages.find((page) => page.number === number)?.text ?? ''
}
