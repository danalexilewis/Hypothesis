// Exercise the production Sharing page and route with a synthetic localhost peer.
import { chromium } from 'playwright'
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import http from 'node:http'
import path from 'node:path'
import assert from 'node:assert/strict'
// @ts-expect-error no upstream types
import WebTorrent from 'webtorrent'
// @ts-expect-error no upstream types
import MemoryChunkStore from 'memory-chunk-store'
import { TorrentDownloads } from '../../src/core/torrent-download'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => boolean) {
  const end = Date.now() + 15_000
  while (!check()) { if (Date.now() > end) throw new Error('Timed out waiting for local peer'); await pause(20) }
}
const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-torrent-ui-'))
const root = path.join(home, 'library'), state = path.join(home, 'state')
const source = process.cwd()
const client = new WebTorrent({ dht: false, tracker: false, lsd: false, utp: false, natUpnp: false, natPmp: false })
let server: http.Server | undefined
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
try {
  await Promise.all(['Papers', 'library', 'content/references', 'content/notes'].map(dir => mkdir(path.join(root, dir), { recursive: true })))
  Object.assign(process.env, {
    NODE_ENV: 'production', HYPOTHESIS_ROOT: root, HYPOTHESIS_INBOX: path.join(root, 'Papers'),
    HYPOTHESIS_HANDBOOK_DIR: path.join(source, 'content/handbook'), HYPOTHESIS_STATE_DIR: state,
    HYPOTHESIS_LAYOUT_DIR: path.join(source, 'tools'), HYPOTHESIS_LAYOUT_PYTHON: path.join(source, 'tools/.venv/bin/python'),
    QMD_CONFIG_DIR: path.join(state, 'config'), XDG_CACHE_HOME: path.join(state, 'cache'),
  })
  delete process.env.HYPOTHESIS_SKIP_INDEX
  const body = '## Page 1\n\nSynthetic torrent study examines zaffrewood observations with a reproducible method.\n'
  const header = { hypothesis: 1, kind: 'paper', title: 'Synthetic torrent study', sourceSha256: 'a'.repeat(64), citation: { url: 'https://example.org/paper', source: 'Synthetic Journal', publishedAt: '2020-01-02' } }
  const markdown = Buffer.from(`---\n${JSON.stringify(header)}\n---\n\n${body}`)
  const seeded = client.seed(markdown, { name: 'paper.md', store: MemoryChunkStore, announce: [] })
  await until(() => seeded.ready && client.torrentPort)
  const downloads = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: client.torrentPort }], disableDht: true })
  ;(globalThis as typeof globalThis & { hypothesisTorrentDownloads?: TorrentDownloads }).hypothesisTorrentDownloads = downloads
  const next = (await import('next')).default
  const app = next({ dev: false, dir: source })
  await app.prepare()
  server = http.createServer(app.getRequestHandler())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || chromium.executablePath() })
  const page = await browser.newPage()
  page.setDefaultTimeout(30_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Test server did not listen')
  await page.goto(`http://127.0.0.1:${address.port}/hypothesis/sharing`)
  await page.getByRole('button', { name: 'Dismiss guide' }).click()
  const receive = page.getByRole('region', { name: 'Receive network Markdown' })
  await receive.getByLabel('Magnet identifier').fill(`magnet:?xt=urn:btih:${seeded.infoHash}`)
  await receive.getByRole('button', { name: 'Download for review' }).click()
  await receive.getByRole('heading', { name: 'Review incoming paper' }).waitFor({ timeout: 90_000 })
  await receive.getByText('Synthetic torrent study', { exact: true }).waitFor()
  assert.equal(await receive.locator('pre').textContent(), body, 'The full received text should be visible for review')
  const claims = receive.getByLabel('Unverified source claims')
  for (const value of [header.sourceSha256, header.citation.url, header.citation.source, header.citation.publishedAt]) await claims.getByText(value, { exact: true }).waitFor()
  assert.equal(await claims.locator('a').count(), 0, 'Sender URLs must remain plain text')
  const before = await readFile(path.join(root, 'library/manifest.json'), 'utf8').then(JSON.parse).catch(() => ({ documents: {} }))
  assert.equal(Object.keys(before.documents).length, 0, 'No study should be saved before approval')
  await receive.getByRole('button', { name: 'Approve and add' }).click()
  await receive.getByText('Item added to your library.', { exact: false }).waitFor({ timeout: 120_000 })
  const manifest = JSON.parse(await readFile(path.join(root, 'library/manifest.json'), 'utf8'))
  const documents = Object.values(manifest.documents) as Array<{ id: string; title: string; pdfPath: string; markdownPath: string; method: string }>
  assert.equal(documents.length, 1)
  assert.equal(documents[0].title, 'Synthetic torrent study')
  assert.equal(documents[0].method, 'shared-markdown')
  assert.equal(documents[0].pdfPath, '')
  assert((await readFile(documents[0].markdownPath, 'utf8')).includes(body.trim()))
  async function pdfs(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true })
    const found = await Promise.all(entries.map(entry => {
      const file = path.join(directory, entry.name)
      return entry.isDirectory() ? pdfs(file) : Promise.resolve(entry.isFile() && /\.pdf$/i.test(entry.name) ? [file] : [])
    }))
    return found.flat()
  }
  assert.deepEqual(await pdfs(root), [], 'Receiving Markdown must not save a PDF')
  const response = await page.request.get(`http://127.0.0.1:${address.port}/hypothesis/api/search?q=zaffrewood`)
  assert(response.ok(), 'Search should succeed')
  const results = await response.json() as { hits?: { href: string }[] }
  assert(results.hits?.some(hit => hit.href === `/references/${documents[0].id}`), 'QMD should find the approved paper')
  assert.deepEqual(errors, [])
  console.log('PASS: localhost Markdown torrent → screened preview → approval → QMD search through Sharing')
} finally {
  if (browser) await browser.close()
  if (server) await new Promise<void>(resolve => server!.close(() => resolve()))
  await new Promise<void>(resolve => client.destroy(() => resolve()))
  await rm(home, { recursive: true, force: true })
}
