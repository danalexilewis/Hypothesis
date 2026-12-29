import { randomBytes } from 'node:crypto'
import { mkdir, open, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { clinicalFindings } from './gate'
import { hasSensitiveContent } from './share-safety'
import { LibraryBusyError, withLibraryMutation } from './library-mutation'
import { reindex } from './library'
import { referencesDir, sha256 } from './paths'
import { loadManifest, saveManifest } from './store'
import { DOCX_LIMITATIONS, MAX_DOCX_BYTES, extractDocx } from './docx'

export const MAX_TEXT_BYTES = 4 * 1024 * 1024
type Format = 'markdown' | 'text' | 'docx'
type Entry = { path: string; hash: string; format: Format; expires: number; cancelled: boolean; approving?: boolean }
const refused = { status: 'refused' as const, message: 'This file cannot be imported.' }
const error = { status: 'error' as const, message: 'Unable to read or import this file.' }

function safe(value: string): boolean {
  let decoded = value
  for (let i = 0; i < 4; i++) {
    const prior = decoded
    try { decoded = decodeURIComponent(decoded) } catch { /* A literal percent is allowed. */ }
    decoded = decoded.replace(/&#(?:x([\da-f]+)|(\d+));/gi, (match, hex: string | undefined, dec: string | undefined) => {
      const n = Number.parseInt(hex ?? dec ?? '', hex ? 16 : 10)
      return Number.isInteger(n) && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : match
    }).replace(/&(?:amp|lt|gt|quot|apos);/gi, m => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[m.toLowerCase()] ?? m)
    if (decoded === prior) break
  }
  return !hasSensitiveContent(value) && !hasSensitiveContent(decoded) && !clinicalFindings(decoded).length
}
function titleValid(title: string): boolean {
  return !!title.trim() && title.length <= 1000 && !/[\x00-\x1f\x7f]/.test(title) && safe(title)
}
export function decodeSourceText(bytes: Buffer): string {
  if (!bytes.length || bytes.length > MAX_TEXT_BYTES) throw new Error('invalid')
  const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  if (!body.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body) || !safe(body)) throw new Error('invalid')
  return body
}
async function readBounded(file: string, limit: number): Promise<Buffer> {
  const handle = await open(file, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > limit) throw new Error('invalid')
    const chunks: Buffer[] = []
    let total = 0
    while (total <= limit) {
      const chunk = Buffer.allocUnsafe(Math.min(65536, limit + 1 - total))
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null)
      if (!bytesRead) break
      total += bytesRead
      if (total > limit) throw new Error('invalid')
      chunks.push(chunk.subarray(0, bytesRead))
    }
    return Buffer.concat(chunks, total)
  } finally { await handle.close() }
}

export class TextPreviews {
  private pending = new Map<string, Entry>()
  constructor(private readonly root: string) {}
  async preview(file: string) {
    try {
      const ext = path.extname(file).toLowerCase()
      const format: Format = ext === '.md' ? 'markdown' : ext === '.txt' ? 'text' : ext === '.docx' ? 'docx' : (() => { throw new Error('invalid') })()
      const title = path.basename(file, path.extname(file))
      const bytes = await readBounded(file, format === 'docx' ? MAX_DOCX_BYTES : MAX_TEXT_BYTES)
      if (!titleValid(title)) return refused
      let body: string
      try { body = format === 'docx' ? await extractDocx(bytes, safe) : decodeSourceText(bytes) } catch { return refused }
      const now = Date.now()
      for (const [key, entry] of this.pending) if (entry.expires <= now) this.pending.delete(key)
      if (this.pending.size >= 100) return error
      const token = randomBytes(32).toString('hex')
      this.pending.set(token, { path: file, hash: sha256(bytes), format, expires: now + 15 * 60_000, cancelled: false })
      return { status: 'ready' as const, token, title, body, format, size: bytes.length, ...(format === 'docx' ? { limitations: DOCX_LIMITATIONS } : {}) }
    } catch { return error }
  }
  cancel(token: string) {
    const entry = this.pending.get(token)
    if (entry) entry.cancelled = true
    this.pending.delete(token)
  }
  async approve(token: string, title: string) {
    const entry = this.pending.get(token)
    if (!entry || entry.expires <= Date.now() || entry.cancelled) { this.pending.delete(token); return { status: 'expired' as const, message: 'Preview expired. Preview the file again.' } }
    if (entry.approving) return error
    entry.approving = true
    if (!titleValid(title)) { this.cancel(token); return refused }
    try {
      const bytes = await readBounded(entry.path, entry.format === 'docx' ? MAX_DOCX_BYTES : MAX_TEXT_BYTES)
      if (sha256(bytes) !== entry.hash) { this.cancel(token); return { status: 'changed' as const, message: 'The file changed. Preview it again.' } }
      let body: string
      try { body = entry.format === 'docx' ? await extractDocx(bytes, safe) : decodeSourceText(bytes) } catch { this.cancel(token); return refused }
      const result = await save(this.root, bytes, body, entry.format, title.trim(), () => !entry.cancelled && Date.now() < entry.expires)
      this.pending.delete(token)
      return { status: 'approved' as const, result }
    } catch (cause) { this.cancel(token); return cause instanceof LibraryBusyError ? { status: 'error' as const, message: cause.message } : error }
  }
}

async function save(root: string, bytes: Buffer, body: string, format: Format, title: string, canProceed: () => boolean) {
  const hash = sha256(bytes)
  const id = `local-${hash}-${format}`
  const sourcePath = path.join(root, 'Sources', `${hash}.${format === 'markdown' ? 'md' : format === 'text' ? 'txt' : 'docx'}`)
  const markdownPath = path.join(referencesDir(root), `${id}.md`)
  const committed = await withLibraryMutation(root, async () => {
    if (!canProceed()) throw new Error('cancelled')
    const manifest = await loadManifest(root)
    const existing = manifest.documents[id]
    if (existing) {
      if (existing.method !== 'local-text' || existing.sourceSha256 !== hash || existing.sourcePath !== sourcePath || existing.sourceFormat !== format || !Buffer.from(await readFile(sourcePath)).equals(bytes)) throw new Error('conflict')
      return { id, title: existing.title, decision: 'unchanged' as const }
    }
    await mkdir(path.dirname(sourcePath), { recursive: true, mode: 0o700 })
    await mkdir(path.dirname(markdownPath), { recursive: true, mode: 0o700 })
    let sourceCreated = false, referenceCreated = false, saved = false
    try {
      if (!canProceed()) throw new Error('cancelled')
      try {
        const file = await open(sourcePath, 'wx', 0o600); sourceCreated = true
        try { await file.writeFile(bytes) } finally { await file.close() }
      } catch (e) {
        if (sourceCreated || (e as NodeJS.ErrnoException).code !== 'EEXIST' || !(await readFile(sourcePath)).equals(bytes)) throw e
      }
      if (!canProceed()) throw new Error('cancelled')
      const metadata = { id, kind: 'reference', title, version: 1, sourceFormat: format, source: { sha256: hash, bytes: bytes.length, format }, conversion: { method: 'local-text', content_sha256: sha256(body) }, versions: [], links: [] }
      // The wrapper adds one separator newline before the unchanged source bytes.
      const wrapper = Buffer.from(`---\n${JSON.stringify(metadata)}\n---\n\n`, 'utf8')
      const file = await open(markdownPath, 'wx', 0o600); referenceCreated = true
      try { await file.writeFile(Buffer.concat([wrapper, Buffer.from(body, 'utf8')])) } finally { await file.close() }
      if (!canProceed()) throw new Error('cancelled')
      manifest.documents[id] = { id, title, pdfPath: '', sourcePath, sourceFormat: format, sourceSha256: hash, markdownPath, method: 'local-text', version: 1, updatedAt: new Date().toISOString() }
      await saveManifest(root, manifest)
      saved = true
      return { id, title, decision: 'added' as const }
    } finally {
      if (!saved) {
        if (referenceCreated) await rm(markdownPath, { force: true })
        if (sourceCreated) await rm(sourcePath, { force: true })
      }
    }
  })
  const index = await reindex(root, 'import').catch(() => null)
  return { ...committed, indexUpdated: index?.ok ?? false }
}
