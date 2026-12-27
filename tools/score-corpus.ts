import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseBbox } from '../src/core/bbox'
import { extractBbox, readPdfInfo } from '../src/core/pdfbin'
import { renderLayout, studyTitle, type LayoutDocument } from '../src/core/layout'
import { scorePaper, textLayerRow, type ScoreRow } from '../src/core/layout-score'

async function main(): Promise<void> {
  const dir = process.argv[2]
  if (!dir) {
    console.error('usage: score-corpus.ts <layout-json-dir>')
    process.exit(2)
  }
  const pdfDir = process.argv[3] ?? path.resolve('examples/pdfs')
  const files = (await readdir(dir)).filter((name) => name.endsWith('.json')).sort()
  if (!files.length) throw new Error('No layout JSON files found.')
  const rows = new Map<number, ScoreRow>()
  const misses: { file: string; page: number; fragment: string }[] = []
  for (const name of files) {
    const raw = await readFile(path.join(dir, name), 'utf8')
    const layout = JSON.parse(raw.slice(raw.indexOf('{'))) as LayoutDocument
    const stem = name.replace(/\.json$/, '')
    const pdf = path.join(pdfDir, `${stem}.pdf`)
    const { title: pdfTitle } = await readPdfInfo(pdf)
    const poppler = parseBbox(await extractBbox(pdf)).map((page, i) => ({
      number: i + 1, text: page.words.map(word => word.text).join(' '),
    }))
    const pages = renderLayout(layout, poppler.length)
    const title = studyTitle({ layout, pdfTitle, pages, fileName: `${stem}.pdf` })
    const pngPaths = await pngs(path.join(dir, stem))
    const scored = scorePaper({ file: `${stem}.pdf`, pages, poppler, title, pngPaths })
    for (const row of scored.rows) rows.set(row.id, row)
    for (const miss of scored.misses) misses.push({ file: stem, page: miss.page, fragment: miss.fragment })
    console.log(`${stem}\tregions ${layout.regions.length}\ttitle ${title}`)
  }
  const layer = textLayerRow(misses)
  rows.set(layer.id, layer)
  const ordered = [...rows.values()].sort((a, b) => a.id - b.id)
  for (const row of ordered) {
    console.log(`${row.pass ? 'PASS' : 'FAIL'} ${row.id}\t${row.name}\t${row.detail}`)
  }
  if (misses.length > 0) {
    console.log('--- misses ---')
    for (const miss of misses.slice(0, 40)) console.log(`${miss.file} p${miss.page}: ${miss.fragment}`)
    if (misses.length > 40) console.log(`... ${misses.length - 40} more`)
  }
  if (ordered.some((row) => !row.pass)) process.exitCode = 1
}

async function pngs(figureDir: string): Promise<string[]> {
  let names: string[]
  try {
    names = await readdir(figureDir)
  } catch {
    return []
  }
  const found: string[] = []
  for (const name of names) {
    if (!name.endsWith('.png')) continue
    const bytes = await readFile(path.join(figureDir, name))
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) found.push(`figures/${name}`)
  }
  return found
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
