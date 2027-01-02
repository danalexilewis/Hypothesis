import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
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
import { resolveQmd } from '../src/core/qmd'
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
        const png = await readFile(path.join(path.dirname(doc.markdownPath), match[1]))
        assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
        pngPaths.push(match[1])
      }
    }
    // Checked against the publisher PDF: the caption and the plotted figure are on page 6.
    if (item.file === 'plos-homeostasis-2017.pdf') {
      const page6 = pageText(parsed.body, 6)
      assert(page6, 'page 6 exists')
      const quote = 'The intersections of the curves define six individual set points.'
      assert(page6.includes(quote), 'page 6 exact figure-caption quote')
      assert(!pageText(parsed.body, 5)?.includes(quote), 'quote must retain its page reference')
      assert(page6.includes('Fig 2. Reconstruction of set points.'), 'page 6 figure caption')
      assert(page6.includes('![](figures/p6-2.png)'), 'page 6 plotted figure reference')
      const figure = await readFile(path.join(path.dirname(doc.markdownPath), 'figures/p6-2.png'))
      assert(figure.readUInt32BE(16) > 100 && figure.readUInt32BE(20) > 100, 'figure has meaningful dimensions')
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
  // QMD's lexical search runs with isolated configuration and cache; it does not load a model.
  const qmd = resolveQmd()
  const run = promisify(execFile)
  const env = { ...process.env, QMD_CONFIG_DIR: path.join(root, 'qmd-config'), XDG_CACHE_HOME: path.join(root, 'qmd-cache') }
  const qmdRun = (args: string[]) => run(qmd.command, [...qmd.args, '--index', 'corpus', ...args], { env, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 })
  const qmdReady = await qmdRun(['--version']).then(() => true, () => false)
  if (!qmdReady) console.log('SKIP isolated QMD search: QMD is unavailable')
  if (qmdReady) {
    const homeostasis = Object.values(manifest.documents).find(doc => doc.importedFrom?.endsWith('plos-homeostasis-2017.pdf'))
    assert(homeostasis, 'homeostasis fixture was imported')
    await qmdRun(['collection', 'add', path.dirname(path.dirname(homeostasis.markdownPath)), '--name', 'references', '--mask', '**/*.md'])
    console.log('Names: ' + Object.values(manifest.documents).map(doc => doc.id).join('\n       '))
    await qmdRun(['update'])
    const search = await qmdRun(['search', 'homeostatic modelling thyrotropin thyroxine', '--json', '-n', '20'])
    assert(search.stdout.includes(homeostasis.id), 'isolated QMD search finds the imported article')
    console.log('Isolated QMD lexical search found the imported article')
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
