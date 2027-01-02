import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { classifyExtract, clinicalFindings } from './gate'
import { parseBbox } from './bbox'
import { sha256 } from './paths'
import { LibraryBusyError } from './library-mutation'
import { titleFromPdfInfo } from './pdfbin'
import { plausibleTitle } from './title'

/** Tokens and candidate text live only in this process; neither is a receipt. */
export type PreviewResult =
  | { status: 'ready'; token: string; title: string | null; abstract: string | null; pages: number; sparsePages: number[] }
  | { status: 'refused' | 'scan' | 'error'; message: string }

type Screen = { status: 'ready'; title: string | null; abstract: string | null; pages: number; sparsePages: number[] } | Exclude<PreviewResult, { status: 'ready' }>
type Extractor = (bytes: Buffer) => Promise<{ text: string; info: string; bbox?: string }>

export function runWithInput(command: string, args: string[], bytes: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    const chunks: Buffer[] = []
    let size = 0
    let failed = false
    const fail = () => { if (!failed) { failed = true; child.kill(); reject(new Error('PDF extraction failed')) } }
    const timer = setTimeout(fail, 60_000)
    child.on('error', fail)
    child.stdin.on('error', fail)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 32 * 1024 * 1024) fail()
      else chunks.push(chunk)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (failed) return
      if (code !== 0) return fail()
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    child.stdin.end(bytes)
  })
}

async function extract(bytes: Buffer): Promise<{ text: string; info: string; bbox: string }> {
  const [text, info, bbox] = await Promise.all([
    runWithInput('pdftotext', ['-layout', '-enc', 'UTF-8', '-', '-'], bytes),
    runWithInput('pdfinfo', ['-'], bytes),
    runWithInput('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', '-', '-'], bytes),
  ])
  return { text, info, bbox }
}

export async function screenPdfBytes(bytes: Buffer, extractor: Extractor = extract): Promise<Screen> {
  try {
    const { text, info, bbox } = await extractor(bytes)
    const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? 0)
    const pdfTitle = titleFromPdfInfo(info)
    const bboxPages = bbox === undefined ? null : parseBbox(bbox)
    if (!pages || (bboxPages && bboxPages.length !== pages)) return { status: 'error', message: 'Unable to screen every page of this PDF.' }
    const gateText = bboxPages ? bboxPages.map((page) => page.words.map((word) => word.text).join(' ')).join('\n') : text
    const findings = clinicalFindings([pdfTitle, text, gateText].filter(Boolean).join('\n'))
    const decision = classifyExtract(gateText, pages, findings)
    if (decision === 'refused') return { status: 'refused', message: 'This PDF was refused by the clinical data gate.' }
    if (decision === 'scan') return { status: 'scan', message: 'This PDF has no usable text layer.' }
    // Only expose an explicitly labelled, bounded passage; absent or ambiguous is missing.
    const match = /(?:^|\n)[ \t]*abstract[ \t]*\n([\s\S]{40,5000}?)(?=\n[ \t]*(?:keywords?|introduction|background|1[. ]+introduction)\b|\f)/i.exec(text)
    // The gate reads text only, so name the pages it could not meaningfully read.
    const sparsePages = (bboxPages ?? []).flatMap((page, index) =>
      page.words.map((word) => word.text).join('').replace(/[^\p{L}\p{N}]/gu, '').length < 40 ? [index + 1] : [])
    return { status: 'ready', title: plausibleTitle(pdfTitle), abstract: match?.[1].trim() ?? null, pages, sparsePages }
  } catch {
    return { status: 'error', message: 'Unable to screen this PDF.' }
  }
}

// A capped read also handles a file that grows after stat, without allocating its full size.
const MAX_PDF_BYTES = 100 * 1024 * 1024
async function readCandidate(path: string): Promise<Buffer> {
  const file = await open(path, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > MAX_PDF_BYTES) throw new Error('PDF too large')
    const chunks: Buffer[] = []
    let total = 0
    while (true) {
      const chunk = Buffer.allocUnsafe(Math.min(1024 * 1024, MAX_PDF_BYTES + 1 - total))
      const { bytesRead } = await file.read(chunk, 0, chunk.length, null)
      if (!bytesRead) break
      total += bytesRead
      if (total > MAX_PDF_BYTES) throw new Error('PDF too large')
      chunks.push(chunk.subarray(0, bytesRead))
    }
    return Buffer.concat(chunks, total)
  } finally { await file.close() }
}

/** A short-lived, in-memory approval capability bound to exactly the bytes screened. */
export class PdfPreviews {
  private pending = new Map<string, { path: string; hash: string; expires: number }>()
  constructor(private readonly extractor: Extractor = extract) {}

  /** Used server-side to avoid listing the same screened bytes more than once. */
  candidateHash(token: string): string | undefined { return this.pending.get(token)?.hash }
  /** The exact screened bytes, or null if the preview expired or the file changed. */
  async screenedBytes(token: string): Promise<Buffer | null> {
    const entry = this.pending.get(token)
    if (!entry || entry.expires <= Date.now()) return null
    const bytes = await readCandidate(entry.path).catch(() => null)
    return bytes && sha256(bytes) === entry.hash ? bytes : null
  }
  discard(token: string): void { this.pending.delete(token) }

  async preview(path: string): Promise<PreviewResult> {
    try {
      const bytes = await readCandidate(path)
      const result = await screenPdfBytes(bytes, this.extractor)
      if (result.status !== 'ready') return result
      const token = randomBytes(32).toString('hex')
      const now = Date.now()
      for (const [key, entry] of this.pending) if (entry.expires <= now) this.pending.delete(key)
      this.pending.set(token, { path, hash: sha256(bytes), expires: now + 15 * 60_000 })
      return { ...result, token }
    } catch {
      return { status: 'error', message: 'Unable to read this PDF.' }
    }
  }

  /** The callback must import these exact bytes, never reopen the original path. */
  async approve<T>(token: string, importVerified: (bytes: Buffer, sourcePath: string) => Promise<T>): Promise<{ status: 'approved'; result: T } | { status: 'changed' | 'expired' | 'refused' | 'scan' | 'error'; message: string }> {
    const entry = this.pending.get(token)
    this.pending.delete(token)
    if (!entry || entry.expires <= Date.now()) return { status: 'expired', message: 'Preview expired. Preview the PDF again.' }
    try {
      const bytes = await readCandidate(entry.path)
      if (sha256(bytes) !== entry.hash) return { status: 'changed', message: 'The PDF changed. Preview it again.' }
      const result = await screenPdfBytes(bytes, this.extractor)
      if (result.status !== 'ready') return result
      return { status: 'approved', result: await importVerified(bytes, entry.path) }
    } catch (error) {
      return { status: 'error', message: error instanceof LibraryBusyError ? error.message : 'Unable to approve this PDF.' }
    }
  }
}
