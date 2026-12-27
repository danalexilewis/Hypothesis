export interface Word {
  xMin: number
  yMin: number
  xMax: number
  yMax: number
  text: string
}

export interface PdfPage {
  width: number
  height: number
  words: Word[]
}

export interface AssembledPage {
  number: number
  text: string
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function attr(source: string, name: string): number {
  const match = new RegExp(`${name}="([0-9.]+)"`).exec(source)
  return match ? Number(match[1]) : 0
}

export function parseBbox(xhtml: string): PdfPage[] {
  const pages: PdfPage[] = []
  const pageRe = /<page\b([^>]*)>([\s\S]*?)<\/page>/g
  for (const pageMatch of xhtml.matchAll(pageRe)) {
    const words: Word[] = []
    const wordRe = /<word\b([^>]*)>([\s\S]*?)<\/word>/g
    for (const wordMatch of pageMatch[2].matchAll(wordRe)) {
      const text = decodeEntities(wordMatch[2]).replace(/\s+/g, ' ').trim()
      if (!text) continue
      words.push({
        xMin: attr(wordMatch[1], 'xMin'),
        yMin: attr(wordMatch[1], 'yMin'),
        xMax: attr(wordMatch[1], 'xMax'),
        yMax: attr(wordMatch[1], 'yMax'),
        text,
      })
    }
    pages.push({
      width: attr(pageMatch[1], 'width'),
      height: attr(pageMatch[1], 'height'),
      words,
    })
  }
  return pages
}

interface Line {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  text: string
}

function toLine(words: Word[]): Line {
  const wordsInOrder = [...words].sort((a, b) => a.xMin - b.xMin)
  return {
    xMin: Math.min(...wordsInOrder.map((word) => word.xMin)),
    xMax: Math.max(...wordsInOrder.map((word) => word.xMax)),
    yMin: Math.min(...wordsInOrder.map((word) => word.yMin)),
    yMax: Math.max(...wordsInOrder.map((word) => word.yMax)),
    text: wordsInOrder.map((word) => word.text).join(' '),
  }
}

function splitWideGaps(words: Word[]): Word[][] {
  const sorted = [...words].sort((a, b) => a.xMin - b.xMin)
  const groups: Word[][] = []
  for (const word of sorted) {
    const current = groups.at(-1)
    const previous = current?.at(-1)
    if (!current || !previous || word.xMin - previous.xMax > 20) groups.push([word])
    else current.push(word)
  }
  return groups
}

function clusterLines(words: Word[]): Line[] {
  const sorted = [...words].sort((a, b) => a.yMin - b.yMin || a.xMin - b.xMin)
  const rows: { words: Word[] }[] = []
  for (const word of sorted) {
    const height = Math.max(1, word.yMax - word.yMin)
    const mid = (word.yMin + word.yMax) / 2
    const row = rows.find((candidate) => {
      const first = candidate.words[0]
      const lineMid = (first.yMin + first.yMax) / 2
      const lineHeight = Math.max(1, first.yMax - first.yMin)
      return Math.abs(mid - lineMid) <= Math.max(height, lineHeight) * 0.45
    })
    if (row) row.words.push(word)
    else rows.push({ words: [word] })
  }
  return rows.flatMap((row) => splitWideGaps(row.words).map(toLine))
}

function readingOrder(lines: Line[], pageWidth: number): Line[] {
  const fullWidth = pageWidth > 0 ? pageWidth * 0.65 : Number.POSITIVE_INFINITY
  const ordered: Line[] = []
  let segment: Line[] = []
  const flush = () => {
    if (segment.length === 0) return
    ordered.push(...orderSegment(segment))
    segment = []
  }
  const sorted = [...lines].sort((a, b) => a.yMin - b.yMin || a.xMin - b.xMin)
  for (const line of sorted) {
    const width = line.xMax - line.xMin
    if (width >= fullWidth) {
      flush()
      ordered.push(line)
    } else {
      segment.push(line)
    }
  }
  flush()
  return ordered
}

function orderSegment(lines: Line[]): Line[] {
  if (lines.length < 4) return [...lines].sort((a, b) => a.yMin - b.yMin || a.xMin - b.xMin)
  const starts = [...lines].sort((a, b) => a.xMin - b.xMin)
  let splitAt = -1
  let widest = 40
  for (let index = 1; index < starts.length; index += 1) {
    const gap = starts[index].xMin - starts[index - 1].xMin
    if (gap > widest) {
      widest = gap
      splitAt = starts[index].xMin
    }
  }
  if (splitAt < 0) return [...lines].sort((a, b) => a.yMin - b.yMin)
  const left = lines.filter((line) => line.xMin < splitAt - widest / 2)
  const right = lines.filter((line) => line.xMin >= splitAt - widest / 2)
  if (left.length < 2 || right.length < 2) return [...lines].sort((a, b) => a.yMin - b.yMin)
  const byY = (a: Line, b: Line) => a.yMin - b.yMin
  return [...left.sort(byY), ...right.sort(byY)]
}

function median(values: number[]): number {
  if (values.length === 0) return 12
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function dehyphenate(lines: string[]): string[] {
  const output: string[] = []
  for (const line of lines) {
    const previous = output.at(-1)
    if (previous?.endsWith('-') && /^(?:[a-z]|\[\[)/.test(line)) {
      output[output.length - 1] = `${previous.slice(0, -1)}${line}`
    } else {
      output.push(line)
    }
  }
  return output
}

export function assemblePages(pages: PdfPage[]): AssembledPage[] {
  return pages.map((page, index) => {
    const lines = readingOrder(clusterLines(page.words), page.width)
    const heights = lines.map((line) => Math.max(1, line.yMax - line.yMin))
    const typical = median(heights)
    const paragraphs: string[][] = []
    let current: string[] = []
    let previous: Line | undefined
    for (const line of lines) {
      const gap = previous ? line.yMin - previous.yMax : 0
      if (previous && gap > typical * 0.55 && current.length > 0) {
        paragraphs.push(current)
        current = []
      }
      current.push(line.text)
      previous = line
    }
    if (current.length > 0) paragraphs.push(current)
    const text = paragraphs
      .map((paragraph) => dehyphenate(paragraph).join(' ').replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim())
      .filter(Boolean)
      .join('\n\n')
    return { number: index + 1, text }
  })
}
