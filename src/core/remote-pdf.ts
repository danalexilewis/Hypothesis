import { randomBytes } from 'node:crypto'
import { sha256 } from './paths'
import { screenPdfBytes } from './preview'

const bucket = 'https://pmc-oa-opendata.s3.amazonaws.com/'
const maxPdf = 20 * 1024 * 1024
const maxMetadata = 256 * 1024
const lifetime = 15 * 60_000
const unavailable = 'A public PDF could not be found. Open the source or choose a local PDF instead.'
type Screen = Awaited<ReturnType<typeof screenPdfBytes>>
type Fetcher = typeof fetch

/** Accept identifiers only from recognized public article links; never fetch the supplied URL. */
export function articleIdentifier(input: string): { kind: 'pmc' | 'pubmed'; id: string } | null {
  const direct = /^PMC([1-9]\d{0,9})$/i.exec(input.trim())
  if (direct) return { kind: 'pmc', id: 'PMC' + direct[1] }
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    const pmc = /^(?:\/pmc)?\/articles\/(PMC[1-9]\d{0,9})\/?$/i.exec(url.pathname)
    if ((url.hostname === 'pmc.ncbi.nlm.nih.gov' || url.hostname === 'www.ncbi.nlm.nih.gov') && pmc) return { kind: 'pmc', id: pmc[1].toUpperCase() }
    const pmid = /^\/([1-9]\d{0,9})\/?$/.exec(url.pathname)
    if (url.hostname === 'pubmed.ncbi.nlm.nih.gov' && pmid) return { kind: 'pubmed', id: pmid[1] }
  } catch { /* Invalid input is unsupported. */ }
  return null
}

async function readBounded(url: string, limit: number, request: Fetcher): Promise<Buffer> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    // URLs are constructed locally from validated IDs. Redirects are never followed.
    const response = await request(url, { redirect: 'error', signal: controller.signal, headers: { accept: '*/*' } })
    if (!response.ok || !response.body) throw new Error('unavailable')
    const size = response.headers.get('content-length')
    if (size && (!/^\d+$/.test(size) || Number(size) > limit)) throw new Error('too large')
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > limit) { await reader.cancel(); throw new Error('too large') }
        chunks.push(Buffer.from(value))
      }
    } finally { reader.releaseLock() }
    return Buffer.concat(chunks, total)
  } finally { clearTimeout(timer); controller.abort() }
}

export async function fetchPublicPdf(input: string, request: Fetcher = fetch): Promise<Buffer | null> {
  try {
    const article = articleIdentifier(input)
    if (!article) return null
    let pmcid = article.id
    if (article.kind === 'pubmed') {
      const url = new URL('https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/')
      url.searchParams.set('ids', article.id)
      url.searchParams.set('format', 'json')
      const body = JSON.parse((await readBounded(url.toString(), maxMetadata, request)).toString('utf8')) as { records?: { pmcid?: unknown }[] }
      const value = body.records?.[0]?.pmcid
      if (typeof value !== 'string' || !/^PMC[1-9]\d{0,9}$/.test(value)) return null
      pmcid = value
    }
    const list = new URL(bucket)
    list.searchParams.set('list-type', '2')
    list.searchParams.set('prefix', pmcid + '.')
    list.searchParams.set('max-keys', '1000')
    const xml = (await readBounded(list.toString(), maxMetadata, request)).toString('utf8')
    if (!/<IsTruncated>false<\/IsTruncated>/.test(xml)) return null
    // Do not infer a preferred version: ask for a local file if more than one PDF is available.
    const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((match) => match[1]).filter((key) => new RegExp(`^${pmcid}\\.\\d+/${pmcid}\\.\\d+\\.pdf$`).test(key)).filter((key) => { const [directory, file] = key.split('/'); return file === directory + '.pdf' })
    if (keys.length !== 1) return null
    const bytes = await readBounded(bucket + keys[0], maxPdf, request)
    return bytes.subarray(0, 5).toString('ascii') === '%PDF-' ? bytes : null
  } catch { return null }
}

export class RemotePapers<Context = undefined> {
  private pending = new Map<string, { bytes: Buffer; hash: string; expires: number; context: Context }>()
  private active = 0
  constructor(private readonly request: Fetcher = fetch, private readonly screen: (bytes: Buffer) => Promise<Screen> = screenPdfBytes) {}
  private prune() { const now = Date.now(); for (const [key, entry] of this.pending) if (entry.expires <= now) this.pending.delete(key) }
  preview(this: RemotePapers<undefined>, input: string) {
    return this.prepare(() => fetchPublicPdf(input, this.request), undefined)
  }
  previewBytes(bytes: Buffer, context: Context) {
    return this.prepare(async () => Buffer.isBuffer(bytes) && bytes.length <= maxPdf && bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) ? Buffer.from(bytes) : null, context)
  }
  private async prepare(load: () => Promise<Buffer | null>, context: Context) {
    this.prune()
    if (this.pending.size + this.active >= 5) return { status: 'error' as const, message: 'Too many previews are open. Wait for them to expire and try again.' }
    this.active++
    try {
      const bytes = await load()
      if (!bytes) return { status: 'unavailable' as const, message: unavailable }
      const hash = sha256(bytes)
      const result = await this.screen(bytes)
      if (result.status !== 'ready') return result
      const token = randomBytes(32).toString('hex')
      this.pending.set(token, { bytes, hash, context, expires: Date.now() + lifetime })
      const timer = setTimeout(() => this.pending.delete(token), lifetime); timer.unref?.()
      return { ...result, token }
    } catch { return { status: 'error' as const, message: 'Could not screen this PDF. Choose a local file instead.' } }
    finally { this.active-- }
  }
  discard(token: string) { this.pending.delete(token) }
  async approve<T>(token: string, ingest: (bytes: Buffer, context: Context) => Promise<T>) {
    const entry = this.pending.get(token)
    this.pending.delete(token)
    if (!entry || entry.expires <= Date.now()) return { status: 'expired' as const, message: 'Preview expired. Find the PDF again.' }
    try {
      const changed = { status: 'changed' as const, message: 'The PDF changed. Preview it again.' }
      if (sha256(entry.bytes) !== entry.hash) return changed
      const result = await this.screen(entry.bytes)
      if (sha256(entry.bytes) !== entry.hash) return changed
      if (result.status !== 'ready') return result
      return { status: 'approved' as const, result: await ingest(entry.bytes, entry.context) }
    } catch { return { status: 'error' as const, message: 'Could not add this PDF. Try again or choose a local file.' } }
  }
}
