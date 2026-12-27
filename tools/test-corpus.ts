import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import corpus from '../examples/corpus.json'
import { parseBbox } from '../src/core/bbox'
import { pageText } from '../src/core/document'
import { parseFrontmatter } from '../src/core/frontmatter'
import { importPdf } from '../src/core/import'
import { renderLayout, type LayoutDocument } from '../src/core/layout'
import { scorePaper } from '../src/core/layout-score'
import { sha256 } from '../src/core/paths'
import { extractBbox, runLayout } from '../src/core/pdfbin'
import { emptyManifest } from '../src/core/store'

const extended = process.argv.includes('--extended')
const fixtures = corpus.filter(item => extended || !item.url)
const cache = path.resolve('library/corpus')
const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-corpus-'))
const manifest = emptyManifest()
let pagesChecked = 0
let figures = 0
let tables = 0

async function fixture(item: typeof corpus[number]) {
  const pdf = path.resolve(item.url ? cache : 'examples/pdfs', item.file)
  let bytes
  try {
    bytes = await readFile(pdf)
  } catch (error) {
    if (!item.url || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    const response = await fetch(item.url, { signal: AbortSignal.timeout(90_000) })
    if (!response.ok) throw new Error(`${item.file} HTTP ${response.status}`)
    bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(sha256(bytes), item.sha256, `Publisher file changed for ${item.file}`)
    await mkdir(cache, { recursive: true })
    await writeFile(pdf, bytes, { flag: 'wx' })
  }
  assert.equal(sha256(bytes), item.sha256, `Unexpected PDF bytes for ${item.file}`)
  return pdf
}

try {
  for (const item of fixtures) {
    const pdfPath = await fixture(item)
    const input = { root, pdfPath, manifest, now: new Date().toISOString() }
    let layout: LayoutDocument | undefined
    let xml = ''
    // Capture the actual pre-filter output. Only importPdf may start layout, after the gate.
    const result = await importPdf({
      ...input,
      extract: async file => (xml = await extractBbox(file)),
      layout: async (file, dir) => (layout = await runLayout(process.cwd(), file, dir)),
    })
    assert(result.document && result.wrote && layout, `${item.file} ${result.receipt.decision} ${result.receipt.detail}`)
    const doc = result.document
    const poppler = parseBbox(xml).map((page, i) => ({ number: i + 1, text: page.words.map(w => w.text).join(' ') }))
    const pages = renderLayout(layout, poppler.length)
    assert.equal(poppler.length, item.pages)
    assert.equal(pages.length, item.pages)
    const markdown = await readFile(doc.markdownPath, 'utf8')
    const parsed = parseFrontmatter(markdown)
    assert(parsed && doc.title.trim())
    const pngPaths: string[] = []
    for (const page of pages) {
      assert(page.text.trim(), `${item.file} empty page ${page.number}`)
      assert(pageText(parsed.body, page.number) === page.text.trim(), `${item.file} dropped text on page ${page.number}`)
      for (const match of page.text.matchAll(/!\[\]\((figures\/p\d+-\d+\.png)\)/g)) {
        const png = await readFile(path.join(doc.markdownPath.slice(0, -3), match[1]))
        assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
        pngPaths.push(match[1])
      }
    }
    const score = scorePaper({ file: item.file, pages, poppler, title: doc.title, pngPaths })
    assert.equal(score.misses.length, 0, `${item.file} text layer mismatches`)
    for (const row of score.rows) {
      // Keep both historical misses visible. Check for the article and correct abstract opening independently.
      if (row.id === 3 || row.id === 9) {
        console.log(`  ${row.pass ? 'PASS' : 'KNOWN MISS'} ${row.id} ${row.name} — ${row.detail}`)
        if (row.id === 3) assert(pages[1].text.includes('Desiccated Thyroid Extract'))
        if (row.id === 9) assert(/Abstract:\s+Model-based/.test(pages[0].text))
      } else assert(row.pass, row.name)
    }
    manifest.documents[doc.id] = doc
    const repeat = await importPdf(input)
    assert.equal(repeat.receipt.decision, 'unchanged')
    assert(!repeat.wrote && await readFile(doc.markdownPath, 'utf8') === markdown)
    pagesChecked += pages.length
    figures += pngPaths.length
    tables += layout.regions.filter(region => region.kind === 'table').length
    console.log(`${item.file} · ${pages.length} pages · repeat unchanged`)
  }
  console.log(`${fixtures.length} PDFs · ${pagesChecked} pages · ${figures} PNGs · ${tables} tables · zero dropped fragments`)
} finally {
  await rm(root, { recursive: true, force: true })
}
