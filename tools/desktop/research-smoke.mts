// Run after npm run build. Uses real PDF screening, layout and QMD, with fictional online responses.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { minimalPdf } from '../../src/core/pdf-fixture'
import { ingestApprovedPdf } from '../../src/core/approved-import'
import { ingestPath } from '../../src/core/library'
import { loadManifest } from '../../src/core/store'
import { parseFrontmatter } from '../../src/core/frontmatter'

const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-discovery-'))
const inbox = path.join(root, 'Papers')
const title = 'Timing of alpine flower visits'
const doi = '10.9999/field-study'
const query = 'alpine flowering'
const nextDoi = '10.9999/seasonal-methods'
const nextTitle = 'Timing methods across seasons'
const nextPdf = minimalPdf(
  [
    nextTitle,
    'The first plots were visited in spring [1].',
    'References',
    '[1] Vale. Timing of alpine flower visits. doi:' + doi,
  ],
  nextTitle,
)
const pdf = minimalPdf([title, 'doi:' + doi, 'Alpine plots showed earlier flowering after spring warming.'], title)
const requests: string[] = []
const reportTitle = 'Valley flowering report'
const reportDoi = '10.9999/valley-report'
const crossrefQueries: string[] = []
const localTitle = 'Flowering in valley meadows'
const originalFetch = globalThis.fetch
Object.assign(process.env, {
  NODE_ENV: 'production',
  HYPOTHESIS_ROOT: root,
  HYPOTHESIS_STATE_DIR: root,
  HYPOTHESIS_LAYOUT_DIR: path.resolve('tools'),
  HYPOTHESIS_LAYOUT_PYTHON: path.resolve('tools/.venv/bin/python'),
  XDG_CACHE_HOME: path.join(root, 'cache'),
  QMD_CONFIG_DIR: path.join(root, 'config'),
})
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return originalFetch(input, init)
  requests.push(url.hostname)
  if (url.hostname === 'api.core.ac.uk') {
    assert.equal(url.searchParams.get('q'), 'doi:"' + nextDoi + '"')
    return Response.json({
      totalHits: 1,
      results: [{ doi: nextDoi, id: 123, downloadUrl: 'https://core.ac.uk/download/567.pdf' }],
    })
  }
  if (url.hostname === 'api.crossref.org') {
    assert.equal(url.pathname, '/works')
    const terms = url.searchParams.get('query.bibliographic') ?? ''
    crossrefQueries.push(terms)
    if (terms === 'Unknown report Vale 2021') return Response.json({ message: { items: [] } })
    const report = {
      title: [reportTitle],
      DOI: reportDoi,
      type: 'journal-article',
      author: [{ family: 'Vale', given: 'Ada' }],
      issued: { 'date-parts': [[2021]] },
      'container-title': ['Valley Field Journal'],
    }
    const draft = { ...report, title: [reportTitle + ' (draft)'], DOI: reportDoi + '-draft', type: 'posted-content' }
    return Response.json({ message: { items: [draft, report] } })
  }
  if (url.hostname === 'eutils.ncbi.nlm.nih.gov' && url.searchParams.get('term') === nextDoi)
    return Response.json({ esearchresult: { idlist: [] } })
  if (url.hostname === 'www.ebi.ac.uk' && url.searchParams.get('query') === 'DOI:"10.9999/linked"')
    return Response.json({ resultList: { result: [{ title: 'Linked field report', source: 'PMC', id: 'PMC44', doi: '10.9999/linked' }] } })
  if (url.hostname === 'pmc-oa-opendata.s3.amazonaws.com' && url.href.includes('PMC44'))
    return url.pathname.endsWith('.pdf')
      ? new Response(new Uint8Array(minimalPdf(['Linked field report', 'The hills received heavy rainfall in summer.'], 'Linked field report')))
      : new Response('<IsTruncated>false</IsTruncated><Key>PMC44.1/PMC44.1.pdf</Key>')
  if (url.hostname === 'www.ebi.ac.uk' && url.searchParams.get('query') === nextDoi)
    return Response.json({ resultList: { result: [{ title: nextTitle, source: 'PMC', id: 'PMC43', doi: nextDoi }] } })
  if (url.hostname === 'pmc-oa-opendata.s3.amazonaws.com' && url.href.includes('PMC43'))
    return url.pathname.endsWith('.pdf')
      ? new Response(new Uint8Array(nextPdf))
      : new Response('<IsTruncated>false</IsTruncated><Key>PMC43.1/PMC43.1.pdf</Key>')
  if (url.hostname === 'www.ebi.ac.uk' && url.searchParams.get('query') === 'meadows')
    return Response.json({
      resultList: { result: [{ title: localTitle, source: 'MED', id: '123', doi: '10.9999/meadows' }] },
    })
  if (url.hostname === 'www.ebi.ac.uk')
    return Response.json({
      resultList: {
        result: [
          {
            title,
            source: 'PMC',
            id: 'PMC42',
            doi,
            firstPublicationDate: '2018-03-01',
            authorString: 'Vale A',
            abstractText: 'We measured flowering across alpine plots in early spring.',
          },
        ],
      },
    })
  if (url.hostname === 'pmc-oa-opendata.s3.amazonaws.com')
    return url.pathname.endsWith('.pdf')
      ? new Response(new Uint8Array(pdf))
      : new Response('<IsTruncated>false</IsTruncated><Key>PMC42.1/PMC42.1.pdf</Key>')
  throw Error('Unexpected network request')
}

async function run() {
  for (const dir of ['Papers', 'watch', 'content/notes', 'content/references', 'content/handbook'])
    await mkdir(path.join(root, dir), { recursive: true })
  const registry = path.join(root, 'watch/registry.json')
  const initial = JSON.stringify({ schedule: { weekday: 'monday', time: '09:00', timezone: 'UTC' }, searches: [] })
  await writeFile(registry, initial)
  const expected = []
  for (let i = 1; i <= 10; i++) {
    const lines = [
      'Field observations ' + i,
      'First visits began in the valley [7].',
      'We repeated the timing survey [7].',
    ]
    if (i <= 7) lines.push('The study used the same protocol [7].')
    lines.push('References', '[7] Vale. Timing of alpine flower visits. doi:' + doi)
    if (i === 10) lines.push('[8] Vale, A. Undated report with no identifier. Preprint.')
    expected.push(
      ...lines.filter((line) => line.endsWith('[7].')).map((text) => ({ source: 'study-' + i, page: 1, text })),
    )
    await writeFile(path.join(inbox, 'study-' + i + '.pdf'), minimalPdf(lines, lines[0]))
  }
  const receipts = await ingestPath(root, inbox)
  assert.equal(receipts.filter((r) => r.decision === 'study').length, 10)
  const documents = (await loadManifest(root)).documents
  assert.equal(expected.length, 27)
  // Studies are named from their details, so look each one up by the file it came from.
  const idFor = (source: string) => Object.values(documents).find(doc => doc.importedFrom === path.join(inbox, source + '.pdf'))!.id
  for (const hit of expected) hit.source = idFor(hit.source)
  for (const { source, text } of expected)
    assert((await readFile(documents[source].markdownPath, 'utf8')).includes(text))
  const graph = async () =>
    JSON.parse(await readFile(path.join(root, 'library/graph.json'), 'utf8')).edges.filter(
      (e: { to: string }) => e.to === 'doi:' + doi,
    ).length
  assert.equal(await graph(), 10)
  const app = createRequire(import.meta.url)('next')({ dev: false, dir: process.cwd() })
  await app.prepare()
  const server = createServer(app.getRequestHandler())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || chromium.executablePath() })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    const address = server.address()
    assert(address && typeof address !== 'string')
    const url = 'http://127.0.0.1:' + address.port + '/hypothesis'
    page.setDefaultTimeout(15000)
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
    page.on('pageerror', (err) => console.error(err.message))
    await page.goto(url)
    await click('Dismiss guide')
    await page.goto(url + '?q=valley&scope=references')
    const panel = page.locator('#citations')
    await panel.getByText('Cited by 10 papers').waitFor()
    await panel.getByText('Missing (1)').waitFor()
    await panel.getByText('27 in-text mentions').waitFor()
    await panel.getByText('See where it’s cited').click()
    const links = panel.locator('a[href*="jump="]').filter({ hasText: '[7]' })
    await links.first().waitFor()
    const locations = await links.evaluateAll((nodes) => nodes.map((node) => (node as HTMLAnchorElement).href))
    assert.equal(new Set(locations).size, 27)
    await page.setViewportSize({ width: 390, height: 780 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1100, height: 850 })
    if (process.env.TRAIL_SCREENSHOT) await page.screenshot({ path: process.env.TRAIL_SCREENSHOT })
    await panel.getByText('Reference 7 · p. 1').first().click()
    await page.locator('.study-reader mark').filter({ hasText: doi }).waitFor()
    await page.getByText('Back to results').click()
    await links.first().waitFor()
    const remaining = [...expected]
    for (const location of locations) {
      await page.goto(location)
      const mark = page.locator('.study-reader [data-page="1"] mark')
      assert.equal(await mark.innerText(), '[7]')
      const id = new URL(location).pathname.split('/').at(-1)
      const text = await mark.evaluate((node) => node.parentElement!.textContent!)
      const index = remaining.findIndex((hit) => hit.source === id && text.includes(hit.text))
      assert(index >= 0)
      remaining.splice(index, 1)
    }
    assert.equal(remaining.length, 0)
    const stale = new URL(locations[0])
    stale.searchParams.set('source', '0'.repeat(64))
    await page.goto(stale.href)
    await page.getByText('This citation location could not be verified.', { exact: false }).waitFor()
    assert.equal(await page.locator('.study-reader mark').count(), 0)
    await page.goto(url + '/graph?view=references&filter=unresolved')
    await panel.getByText('See where it’s cited').click()
    await panel.locator('select[name="target"]').selectOption(idFor('study-1'))
    await click('Confirm match')
    await panel.getByText('In library (1)').click()
    await panel.getByText('See where it’s cited').click()
    await click('Undo match')
    await panel.getByText('Needs matching (1)').waitFor()
    await panel.getByText('Needs matching (1)').click()
    await click('Find DOI')
    const articleTitle = panel.getByLabel('Article title', { exact: true })
    await articleTitle.fill('Unknown report')
    await panel.getByLabel('Author', { exact: true }).fill('Vale')
    await panel.getByLabel('Year', { exact: true }).fill('2021')
    assert.deepEqual(requests, [])
    await click('Search Crossref')
    await panel.getByText('No DOI candidates found.', { exact: false }).waitFor()
    const confirmDoi = panel.getByRole('button', { name: 'Confirm DOI', exact: true })
    assert.equal(await confirmDoi.count(), 0)
    await articleTitle.fill(reportTitle)
    assert.deepEqual(crossrefQueries, ['Unknown report Vale 2021'])
    await click('Search Crossref')
    const draft = panel.getByRole('region', { name: reportTitle + ' (draft)', exact: true })
    const published = panel.getByRole('region', { name: reportTitle, exact: true })
    await draft.getByText(/preprint/i).waitFor()
    await panel.getByText('This citation mentions a preprint.', { exact: false }).waitFor()
    await published.getByText('Ada Vale').waitFor()
    await published.getByText('Valley Field Journal · 2021').waitFor()
    await page.setViewportSize({ width: 390, height: 780 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1100, height: 850 })
    assert.deepEqual(crossrefQueries, ['Unknown report Vale 2021', reportTitle + ' Vale 2021'])
    assert.equal(await confirmDoi.count(), 2)
    if (process.env.CROSSREF_SCREENSHOT) {
      await panel
        .getByRole('region', { name: 'Find DOI with Crossref' })
        .screenshot({ path: process.env.CROSSREF_SCREENSHOT })
    }
    await confirmDoi.nth(1).press('Enter')
    await panel.locator('a[aria-current=page]').filter({ hasText: 'Missing (2)' }).waitFor()
    const matched = panel.locator('article').filter({ hasText: 'Reference 8 · p. 1' })
    await matched.getByText('Undated report with no identifier.', { exact: false }).first().waitFor()
    await matched.getByText('You matched this entry to DOI ' + reportDoi + '.').waitFor()
    await matched.getByRole('button', { name: 'Find article', exact: true }).click()
    await matched.getByText('Send only DOI ' + reportDoi + ' to PubMed, Europe PMC and CORE?').waitFor()
    await page.reload()
    await matched.getByRole('button', { name: 'Undo DOI match', exact: true }).click()
    await panel.locator('a[aria-current=page]').filter({ hasText: 'Needs matching (1)' }).waitFor()
    await matched.getByRole('button', { name: 'Find DOI', exact: true }).waitFor()
    await panel.getByText('Missing (1)').waitFor()
    assert.deepEqual(requests, ['api.crossref.org', 'api.crossref.org'])
    requests.length = 0
    console.log(
      'PASS Crossref consent, empty results, version warning, selected DOI, article consent and undo after reload',
    )
    await page.goto(url + '?q=valley&scope=references')
    await panel.getByRole('button', { name: 'Find article', exact: true }).click()
    await panel.getByText('Send only DOI ' + doi + ' to PubMed, Europe PMC and CORE?').waitFor()
    assert.deepEqual(requests, [])
    await page.goto(url)
    await page.fill('#library-query', query)
    await click('Search')
    await page.getByRole('heading', { name: 'Search results' }).waitFor()
    await page.getByRole('button', { name: 'Find new papers' }).click()
    assert.equal(await page.inputValue('#research-terms'), query)
    assert.deepEqual(requests, [])
    await page.getByLabel('PubMed', { exact: true }).uncheck()
    await click('Search online')
    await page.getByText('Read abstract', { exact: true }).click()
    assert.deepEqual(requests, ['www.ebi.ac.uk'])
    if (process.env.RESEARCH_SCREENSHOT) await page.screenshot({ path: process.env.RESEARCH_SCREENSHOT })
    await page.setViewportSize({ width: 390, height: 780 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.setViewportSize({ width: 1100, height: 850 })
    await click('Get full text')
    await click('Find public PDF')
    await click('Cancel')
    assert.equal(Object.keys((await loadManifest(root)).documents).length, 10)
    await click('Find public PDF')
    await click('Approve and add PDF')
    await page.getByText('Indexed by QMD', { exact: false }).waitFor()
    assert.equal(await readFile(registry, 'utf8'), initial)
    assert.equal(await page.inputValue('#library-query'), query)
    await page.getByText('Read page 1', { exact: true }).click()
    assert.equal(await page.locator('main.study mark').first().innerText(), 'Alpine plots showed earlier flowering')
    await page.getByText('Back to results', { exact: true }).click()
    await page.locator('nav[aria-label="Filter results"] a[aria-current=page]', { hasText: 'Papers' }).waitFor()
    const added = Object.values((await loadManifest(root)).documents).find((d) => d.title === title)
    assert(added)
    assert.equal(
      (parseFrontmatter(await readFile(added.markdownPath, 'utf8'))?.data.citation as { doi: string }).doi,
      doi,
    )
    // Re-approving identical bytes must not add a second source or lose its identifiers.
    const duplicate = await ingestApprovedPdf(root, pdf)
    assert.equal(duplicate.decision, 'unchanged')
    assert.equal(duplicate.id, added.id)
    assert.equal(await graph(), 10)
    await page.goto(url + '/graph?view=references&filter=available')
    await panel.getByText('Cited by 10 papers').waitFor()
    await panel.getByText('27 in-text mentions').waitFor()
    await panel.getByText('Missing (0)').waitFor()
    await panel.getByText('Open paper →').waitFor()
    console.log(
      'PASS 10 citing papers, 27 reader jumps, stale warning, manual match and undo, stable counts after import',
    )
    await page.goto(url + '?q=' + encodeURIComponent(query) + '&scope=references')
    await page.getByRole('button', { name: 'Find new papers' }).click()
    await click('Search online')
    await page.getByText('In your library · Open paper').waitFor()
    await page.getByText('Save this search').click()
    await page.locator('.search-card').first().waitFor()
    assert.equal(await readFile(registry, 'utf8'), initial)
    await page.goto(url)
    await page.getByRole('button', { name: 'Find new papers' }).click()
    await page.fill('#research-terms', 'meadows')
    await page.getByLabel('PubMed', { exact: true }).uncheck()
    await click('Search online')
    await click('Get full text')
    await click('Find public PDF')
    await page.getByText('A public PDF could not be found.', { exact: false }).waitFor()
    await click('Choose a local PDF')
    const localFile = path.join(root, 'local.pdf')
    await writeFile(
      localFile,
      minimalPdf(
        ['Flowering in valley meadows', 'We compared the timing of flowering in twelve meadows in the valley.'],
        localTitle,
      ),
    )
    await page.getByLabel('PDF path').fill(localFile)
    await click('Preview PDF')
    await page.getByText('Full PDF screened', { exact: false }).waitFor()
    const cli = process.env.HYPOTHESIS_QMD_CLI
    process.env.HYPOTHESIS_QMD_CLI = path.join(root, 'missing.cjs')
    await click('Add to library')
    await page.getByText('Saved to your library', { exact: false }).waitFor()
    await page.getByText('Showing paper titles only.', { exact: false }).waitFor()
    await page.locator('.result').getByText(localTitle).waitFor()
    if (cli) process.env.HYPOTHESIS_QMD_CLI = cli
    else delete process.env.HYPOTHESIS_QMD_CLI
    await page.getByText('Retry search').click()
    await page.getByText('QMD · Papers', { exact: false }).waitFor()
    const final = Object.values((await loadManifest(root)).documents)
    assert.equal(final.length, 12)
    const local = final.find((d) => d.title === localTitle)
    assert(local)
    const citation = parseFrontmatter(await readFile(local.markdownPath, 'utf8'))?.data.citation as { pmid: string }
    assert.equal(citation.pmid, '123')
    await page.getByText('Read page 1', { exact: true }).waitFor()
    // An approved title may contain terms absent from the PDF's text layer.
    const titleOnly = await ingestApprovedPdf(
      root,
      minimalPdf([
        'Methods used across the mountains during the season [1].',
        'References',
        '[1] Vale. Timing methods. doi:' + nextDoi,
      ]),
      'Phenology register',
    )
    await page.goto(url + '?q=phenology&scope=references')
    const titleLink = page.locator('.result a').filter({ hasText: 'Phenology register' })
    await titleLink.waitFor()
    assert((await titleLink.getAttribute('href'))?.includes('passage=none'))
    assert.equal(titleOnly.decision, 'study')
    console.log(
      'PASS one-off discovery, preview, cancel, approval, real QMD passage, return, known article, unsaved schedule, local PDF and index recovery',
    )

    const available = (question: string) => url + '?q=' + question + '&scope=references&filter=available'
    const review = panel.getByLabel('Review status', { exact: true })
    const work = panel.locator('article').filter({ hasText: '27 in-text mentions' })
    const status = (name: string) => work.getByText(name, { exact: true }).waitFor()
    const networkBeforeReview = requests.slice()
    await page.goto(available('valley'))
    await panel.getByText('Missing (0)').waitFor()
    await status('Unchecked')
    await page.setViewportSize({ width: 390, height: 780 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await work.getByText('Open paper →').press('Enter')
    const reader = page.locator('#paper-review')
    await reader.getByText('Unchecked', { exact: true }).waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await reader.getByRole('button', { name: 'Mark as checked', exact: true }).press('Enter')
    await reader.getByText('Checked', { exact: true }).waitFor()
    await page.getByText('Back to results', { exact: true }).click()
    await status('Checked')
    await page.setViewportSize({ width: 1100, height: 850 })
    await page.reload()
    await status('Checked')
    await review.selectOption('unchecked')
    await work.waitFor({ state: 'hidden' })
    await review.selectOption('checked')
    await status('Checked')
    await work.getByText('See where it’s cited').click()
    await links.nth(26).waitFor()
    assert.equal(await links.count(), 27)

    await page.goto(available('survey'))
    await status('Unchecked')
    await click('Review later')
    await status('Later')
    await click('Undo')
    await status('Unchecked')
    await page.reload()
    await status('Unchecked')
    await click('Review later')
    await status('Later')
    const cache = path.join(root, 'library/reference-graph.json')
    await rm(cache)
    await page.goto(available('valley'))
    await status('Checked')
    assert.equal(JSON.parse(await readFile(cache, 'utf8')).version, 1)
    await page.goto(available('survey'))
    await review.selectOption('later')
    await status('Later')
    assert.deepEqual(requests, networkBeforeReview)
    console.log(
      'PASS article consent, unchecked import, reader check and return, filters, undo, reload and independent questions after cache rebuild',
    )
    await page.goto(url + '?q=phenology&scope=references')
    await click('Find article')
    await click('Search by identifier')
    await panel.getByRole('heading', { name: nextTitle, exact: true }).waitFor()
    await panel.getByRole('link', { name: 'Read on CORE ↗' }).waitFor()
    assert.deepEqual(requests.slice(networkBeforeReview.length).sort(), [
      'api.core.ac.uk',
      'eutils.ncbi.nlm.nih.gov',
      'www.ebi.ac.uk',
    ])
    await click('Find public PDF')
    await click('Approve and add PDF')
    await panel.getByText('Paper saved. Indexed by QMD.', { exact: false }).waitFor()
    await panel.getByText('Missing (0)').waitFor()
    await panel.getByRole('link', { name: 'Open paper', exact: true }).click()
    await reader.getByText('Unchecked', { exact: true }).waitFor()
    await reader.getByText('“phenology”').waitFor()
    await reader.getByText('Follow this paper’s references', { exact: false }).click()
    await panel.getByText('“phenology”').waitFor()
    await panel.getByText('Cited by 1 paper', { exact: true }).waitFor()
    await panel.getByText(title, { exact: true }).waitFor()
    await review.selectOption('unchecked')
    await page.waitForURL(/review=unchecked/)
    await click('Review later')
    await panel.locator('article').waitFor({ state: 'hidden' })
    await click('Undo')
    await panel.locator('article').getByText('Unchecked', { exact: true }).waitFor()
    console.log(
      'PASS identifier lookup, approved import, QMD receipt, follow-on references and undo from a filtered list',
    )
    const linked = 'hypothesis://article/doi/10.9999/linked'
    const paste = async () => {
      await page.goto(url + '?view=findings')
      await page.locator('#save-link').fill(linked)
      await click('Save link')
    }
    const before = Object.keys((await loadManifest(root)).documents).length
    await paste()
    await page.getByRole('heading', { name: 'Review PDF' }).waitFor()
    assert.equal(Object.keys((await loadManifest(root)).documents).length, before)
    await click('Approve and add PDF')
    await page.waitForURL('**/references/**')
    const saved = page.url()
    assert.equal(Object.keys((await loadManifest(root)).documents).length, before + 1)
    const calls = requests.slice()
    await paste()
    await page.waitForURL(saved)
    assert.deepEqual(requests, calls)
    for (const address of [linked, 'https://doi.org/10.9999/linked?tracking=ignored']) {
      await page.goto(url)
      await page.locator('#library-query').fill(address)
      await page.locator('#library-query').press('Enter')
      await page.waitForURL(saved)
    }
    assert.deepEqual(requests, calls)
    console.log('PASS article link, screened PMC preview, approval and offline reopen through both search links')
  } finally {
    await browser.close()
    server.close()
    await app.close()
  }
}
try {
  await run()
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await rm(root, { recursive: true, force: true })
}
