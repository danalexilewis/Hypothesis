import { execFile } from 'node:child_process'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { studyDocument } from './core/document'
import { withLibraryMutation } from './core/library-mutation'
import { parseFrontmatter } from './core/frontmatter'
import { RECOGNIZER_VERSION, clinicalFindings, classifyExtract } from './core/gate'
import { readPdfInfo } from './core/pdfbin'
import { studyName } from './core/import'
import { readRecord, writeRecord } from './core/paper-record'
import { legacyMarkdownPath, libraryDir, sha256, studyMarkdownPath, studyPdfPath, writeText } from './core/paths'
import { plausibleTitle } from './core/title'
import { loadFailures, loadManifest, saveFailures, saveManifest } from './core/store'
import type { Receipt } from './core/types'

const exec = promisify(execFile)
const MODEL = 'grok-4.7'
const PAGE_CAP = 8

export async function repairFailures(root: string, now: string): Promise<Receipt[]> {
  return withLibraryMutation(root, () => repairFailuresLocked(root, now))
}

async function repairFailuresLocked(root: string, now: string): Promise<Receipt[]> {
  const failures = await loadFailures(root)
  const scans = failures.filter((failure) => failure.reason === 'scan' || failure.reason === 'encrypted')
  if (scans.length === 0) return []
  if (!process.env.XAI_API_KEY) {
    return scans.map((failure) => ({
      at: now,
      pdfPath: failure.pdfPath,
      id: failure.id,
      sha256: null,
      pages: null,
      title: null,
      decision: 'error' as const,
      findings: [],
      toolchain: { pdftotext: null, pdfinfo: null, qmd: null, recognizers: RECOGNIZER_VERSION },
      detail: 'Set XAI_API_KEY to transcribe scans. Nothing was sent.',
    }))
  }
  const receipts: Receipt[] = []
  const manifest = await loadManifest(root)
  const remaining = failures.filter((failure) => failure.reason === 'extractor_failed')
  for (const failure of scans) {
    const receipt = await repairOne(root, failure.pdfPath, failure.id, manifest, now, failure.sourceSha256)
    receipts.push(receipt)
    if (receipt.decision !== 'study' && receipt.decision !== 'refused') remaining.push({ ...failure, detail: receipt.detail, at: now })
  }
  await saveManifest(root, manifest)
  await saveFailures(root, remaining)
  return receipts
}

async function repairOne(
  root: string,
  pdfPath: string,
  id: string,
  manifest: Awaited<ReturnType<typeof loadManifest>>,
  now: string,
  scannedSha: string | undefined,
): Promise<Receipt> {
  const bytes = await readFile(pdfPath)
  const sourceSha = sha256(bytes)
  if (sourceSha !== scannedSha) {
    return {
      at: now, pdfPath, id, sha256: sourceSha, pages: null, title: null, decision: 'error', findings: [],
      toolchain: { pdftotext: null, pdfinfo: null, qmd: null, recognizers: RECOGNIZER_VERSION },
      detail: 'Import this PDF again to verify that it still needs transcription. Nothing was sent.',
    }
  }
  const cache = path.join(libraryDir(root), 'llm-cache', `${sourceSha}.md`)
  let pageText: string
  try {
    pageText = await readFile(cache, 'utf8')
  } catch {
    pageText = await transcribe(bytes)
  }
  const pages = pageText
    .split(/\n(?=## Page \d+)/)
    .map((section) => {
      const number = Number(/^## Page (\d+)/.exec(section)?.[1] ?? '0')
      const text = section.replace(/^## Page \d+\n+/, '').trim()
      return { number, text }
    })
    .filter((page) => page.number > 0)
  const findings = clinicalFindings(pages.map((page) => page.text).join('\n'))
  const decision = classifyExtract(pages.map((page) => page.text).join('\n'), pages.length, findings)
  if (decision !== 'study') {
    await rm(cache, { force: true })
    return {
      at: now,
      pdfPath: decision === 'refused' ? '[withheld]' : pdfPath,
      id: decision === 'refused' ? null : id,
      sha256: sourceSha,
      pages: pages.length,
      title: null,
      decision: decision === 'refused' ? 'refused' : 'scan',
      findings,
      toolchain: { pdftotext: null, pdfinfo: null, qmd: null, recognizers: RECOGNIZER_VERSION },
      detail:
        decision === 'refused'
          ? 'The transcription tripped the patient-data gate and was not indexed.'
          : 'The transcription was still too thin to index.',
    }
  }
  await writeText(cache, pageText)
  const info = await readPdfInfo(pdfPath).catch(() => ({ title: null, pages: pages.length, encrypted: false }))
  const title = plausibleTitle(info.title) ?? pages[0]?.text.split('\n').find(Boolean) ?? path.basename(pdfPath)
  const existing = Object.values(manifest.documents).find((document) => document.pdfPath === pdfPath || document.importedFrom === pdfPath)
  const folder = !existing || existing.markdownPath === studyMarkdownPath(root, existing.id)
  // A scan carries no DOI to look up, so a new study is named from its title alone.
  id = existing?.id ?? studyName(root, { title }, manifest)
  const retained = folder ? studyPdfPath(root, id) : pdfPath
  let previous: Record<string, unknown> | undefined
  if (existing) {
    previous = parseFrontmatter(await readFile(existing.markdownPath, 'utf8').catch(() => ''))?.data
  }
  const built = studyDocument({
    id,
    title,
    pdfPath: retained,
    fileName: path.basename(pdfPath),
    sourceSha,
    bytes: bytes.length,
    pages,
    method: 'transcription',
    poppler: null,
    model: MODEL,
    previous,
    now,
  })
  const markdownPath = folder ? studyMarkdownPath(root, id) : legacyMarkdownPath(root, id)
  if (folder) await writeText(retained, bytes)
  await writeText(markdownPath, built.markdown)
  if (folder) {
    await writeRecord(root, id, {
      ...(await readRecord(root, id) ?? { authors: [] }),
      title,
      source: { pdfSha256: sourceSha, bytes: bytes.length, pages: pages.length },
      conversion: { method: 'transcription', poppler: null },
    })
  }
  manifest.documents[id] = {
    id,
    pdfPath: retained,
    ...(folder && retained !== pdfPath ? { importedFrom: pdfPath } : {}),
    sourceSha256: sourceSha,
    version: built.frontmatter.version,
    method: 'transcription',
    markdownPath,
    title,
    updatedAt: now,
  }
  return {
    at: now,
    pdfPath,
    id,
    sha256: sourceSha,
    pages: pages.length,
    title,
    decision: 'study',
    findings: [],
    toolchain: { pdftotext: null, pdfinfo: null, qmd: null, recognizers: RECOGNIZER_VERSION },
    detail: `Transcribed with ${MODEL}. This is not the publisher's text layer.`,
  }
}

async function transcribe(bytes: Buffer): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'hypothesis-scan-'))
  try {
    const pdfPath = path.join(directory, 'scan.pdf')
    await writeFile(pdfPath, bytes)
    await exec('pdftoppm', ['-png', '-r', '72', '-f', '1', '-l', String(PAGE_CAP), pdfPath, path.join(directory, 'page')], {
      timeout: 120_000,
    })
    const files = (await readdir(directory)).filter((name) => name.endsWith('.png')).sort()
    const { Grok } = await import('@grok/sdk')
    const client = new Grok()
    const sections: string[] = []
    for (const [index, file] of files.entries()) {
      const png = await readFile(path.join(directory, file))
      const image = new Blob([png], { type: 'image/png' })
      const response = await client.responses.create({
        model: MODEL,
        input: [
          {
            role: 'user',
            content: [
              {
                type: 'input_text',
                text: 'Transcribe this scanned page. Keep the printed words in reading order. Do not summarize, translate, or add commentary. If a word is unreadable, write [illegible]. Plain paragraphs only.',
              },
              { type: 'input_image', image },
            ],
          },
        ],
      })
      sections.push(`## Page ${index + 1}\n\n${response.toText().trim()}`)
    }
    return `${sections.join('\n\n')}\n`
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
