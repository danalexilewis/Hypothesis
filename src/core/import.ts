import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseBbox } from './bbox'
import { studyDocument } from './document'
import { parseFrontmatter, type ApprovedCitation } from './frontmatter'
import { stringify } from 'yaml'
import { RECOGNIZER_VERSION, classifyExtract, clinicalFindings, type Toolchain } from './gate'
import { renderLayout, retainTextLayer, studyTitle, type LayoutDocument } from './layout'
import { ownDois, lookupPaper, type PaperDetails } from './paper-details'
import { paperName } from './paper-name'
import { readRecord, writeRecord } from './paper-record'
import { LAYOUT_TOOL, commandVersion, extractBbox, layoutMethod, readPdfInfo, runLayout, titleFromPdfInfo, which } from './pdfbin'
import { sha256, studyDir, studyMarkdownPath, studyPdfPath, legacyMarkdownPath, writeText } from './paths'
import { runWithInput } from './preview'
import { slugifyPath, uniqueSlug } from './slug'
import type { FailureRecord, Manifest, ManifestDocument, Receipt } from './types'

export interface ImportResult {
  receipt: Receipt
  document: ManifestDocument | null
  failure: FailureRecord | null
  wrote: boolean
}

// Reassemble older output once, even when the input bytes and layout engine match.
const ASSEMBLY_REVISION = 2

let toolchainCache: Toolchain | null = null

export async function probeToolchain(): Promise<Toolchain> {
  if (toolchainCache) return toolchainCache
  const [pdftotext, pdfinfo, qmd] = await Promise.all([
    commandVersion('pdftotext'),
    commandVersion('pdfinfo'),
    process.env.HYPOTHESIS_QMD_CLI ? 'bundled' : which('qmd'),
  ])
  toolchainCache = { pdftotext, pdfinfo, qmd, recognizers: RECOGNIZER_VERSION }
  return toolchainCache
}

export function clearToolchainCache(): void {
  toolchainCache = null
}

interface ImportPdfInput {
  root: string
  pdfPath: string
  relativeTo?: string
  manifest: Manifest
  now: string
  extract?: (file: string) => Promise<string>
  info?: (file: string) => Promise<{ title: string | null; pages: number; encrypted: boolean }>
  layout?: (file: string, figureDir: string) => Promise<LayoutDocument>
  /** Exact bytes approved by the local preview. Screened again before any disk staging. */
  verifiedBytes?: Buffer
  approvedTitle?: string
  approvedCitation?: ApprovedCitation
  /** Corrections typed in the preview. They replace what the lookup found. */
  approvedAuthor?: string
  approvedPublished?: string
  /** Finds the authors and date for a DOI printed in the paper. */
  lookup?: typeof lookupPaper
}

export async function importPdf(input: ImportPdfInput): Promise<ImportResult> {
  if (input.verifiedBytes) input = { ...input, verifiedBytes: Buffer.from(input.verifiedBytes) }
  if (input.approvedTitle !== undefined && (!input.approvedTitle.trim() || input.approvedTitle.length > 1000 || /[\r\n]/.test(input.approvedTitle) || clinicalFindings(input.approvedTitle).length)) {
    throw new Error('The approved title could not pass the clinical data gate.')
  }
  const author = input.approvedAuthor?.trim()
  const published = input.approvedPublished?.trim()
  if (author && (author.length > 100 || /[\r\n]/.test(author) || clinicalFindings(author).length)) {
    throw new Error('The author name could not pass the clinical data gate.')
  }
  if (published && !/^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(published)) {
    throw new Error('Enter the publication date as YYYY, YYYY-MM or YYYY-MM-DD.')
  }
  input = { ...input, approvedAuthor: author || undefined, approvedPublished: published || undefined }
  if (input.approvedCitation !== undefined) input = { ...input, approvedCitation: validateCitation(input.approvedCitation) }
  return importPdfInner(input)
}

async function importPdfInner(input: ImportPdfInput): Promise<ImportResult> {
  const toolchain = await probeToolchain()
  const absolute = path.resolve(input.pdfPath)
  const base = emptyReceipt(absolute, toolchain, input.now)
  if (!toolchain.pdftotext || !toolchain.pdfinfo) {
    return {
      receipt: {
        ...base,
        decision: 'error',
        detail: 'pdftotext and pdfinfo from poppler have to be installed before a study can be assembled.',
      },
      document: null,
      failure: null,
      wrote: false,
    }
  }

  let bytes: Buffer
  try {
    bytes = input.verifiedBytes ? Buffer.from(input.verifiedBytes) : await readFile(absolute)
  } catch (error) {
    return {
      receipt: { ...base, decision: 'error', detail: errorMessage(error) },
      document: null,
      failure: null,
      wrote: false,
    }
  }
  const sourceSha = sha256(bytes)
  const documents = Object.values(input.manifest.documents)
  const existing = documents.find((document) => document.pdfPath === absolute || document.importedFrom === absolute)
    // Approved bytes have no lasting source path, so the same PDF is recognised by its digest.
    ?? (input.verifiedBytes ? documents.find((document) => document.pdfPath && document.sourceSha256 === sourceSha) : undefined)
  const method = layoutMethod(LAYOUT_TOOL)
  if (
    existing &&
    existing.sourceSha256 === sourceSha &&
    existing.method === method &&
    existing.assemblyRevision === ASSEMBLY_REVISION
  ) {
    const title = input.approvedTitle?.trim() ?? existing.title
    if (existing.markdownPath === studyMarkdownPath(input.root, existing.id)) {
      const retained = await readFile(existing.pdfPath).catch(() => null)
      if (!retained || sha256(retained) !== sourceSha) await writeText(existing.pdfPath, bytes)
    }
    if (input.approvedTitle !== undefined || input.approvedCitation !== undefined) {
      const markdown = await readFile(existing.markdownPath, 'utf8')
      const parsed = parseFrontmatter(markdown)
      if (!parsed) throw new Error('The existing study frontmatter could not be read.')
      if (input.approvedCitation?.provider && parsed.data.citation) {
        const previous = parsed.data.citation as ApprovedCitation
        const next = input.approvedCitation
        // A second download of identical bytes cannot silently reassign a reviewed copy.
        if ((previous.doi && previous.doi !== next.doi) || (previous.pmid && previous.pmid !== next.pmid) ||
            (previous.version && previous.version !== 'unknown' && previous.version !== next.version)) {
          throw new Error('The existing study has a different identifier or version.')
        }
      }
      const citationMatches = input.approvedCitation === undefined || sameCitation(parsed.data.citation, input.approvedCitation)
      if (title !== existing.title || title !== parsed.data.title || !citationMatches) {
        const data = { ...parsed.data, title, ...(input.approvedCitation ? { citation: input.approvedCitation } : {}) }
        const yaml = stringify(data, { lineWidth: 0, sortMapEntries: true }).trimEnd()
        await writeText(existing.markdownPath, `---\n${yaml}\n---\n${parsed.body}`)
        const record = existing.markdownPath === studyMarkdownPath(input.root, existing.id) ? await readRecord(input.root, existing.id) : null
        if (record) await writeRecord(input.root, existing.id, { ...record, title })
        const document = { ...existing, title, updatedAt: input.now }
        return {
          receipt: { ...base, id: existing.id, sha256: sourceSha, title, decision: 'study', detail: 'Updated approved study metadata.' },
          document, failure: null, wrote: true,
        }
      }
    }
    return {
      receipt: {
        ...base,
        id: existing.id,
        sha256: sourceSha,
        title: existing.title,
        decision: 'unchanged',
        detail: 'The PDF bytes match the indexed study. The markdown was left as it is.',
      },
      document: existing,
      failure: null,
      wrote: false,
    }
  }

  let info: { title: string | null; pages: number; encrypted: boolean }
  let xhtml: string
  let metadata: string
  try {
    const [rawInfo, rawBbox] = await Promise.all([
      runWithInput('pdfinfo', ['-'], bytes),
      runWithInput('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', '-', '-'], bytes),
    ])
    info = {
      title: titleFromPdfInfo(rawInfo),
      pages: Number(/^Pages:[ \t]+(\d+)/m.exec(rawInfo)?.[1] ?? '0'),
      encrypted: /^Encrypted:[ \t]+yes/m.test(rawInfo),
    }
    xhtml = rawBbox
    metadata = rawInfo
    if (!info.pages || parseBbox(xhtml).length !== info.pages) throw new Error('Unable to screen every page of this PDF.')
  } catch (error) {
    const failure: FailureRecord = {
      id: existing?.id ?? slugFor(absolute, input.relativeTo, input.manifest),
      pdfPath: absolute,
      reason: 'extractor_failed',
      detail: errorMessage(error),
      at: input.now,
    }
    return {
      receipt: { ...base, sha256: sourceSha, id: failure.id, decision: 'error', detail: failure.detail },
      document: null,
      failure,
      wrote: false,
    }
  }

  const poppler = parseBbox(xhtml).map((page, index) => ({
    number: index + 1,
    text: page.words.map((word) => word.text).join(' '),
  }))
  const joined = poppler.map((page) => page.text).join('\n')
  const findings = clinicalFindings([info.title, joined].filter(Boolean).join('\n'))
  const decision = classifyExtract(joined, poppler.length, findings)
  // Names a failure. A new study is named from its details once it is assembled.
  let id = existing?.id ?? slugFor(absolute, input.relativeTo, input.manifest)
  const receiptBase: Receipt = {
    ...base,
    id,
    sha256: sourceSha,
    pages: poppler.length || info.pages,
    title: info.title,
    findings,
  }

  if (decision === 'refused') {
    return {
      receipt: {
        ...receiptBase,
        pdfPath: '[withheld]',
        id: null,
        title: null,
        decision: 'refused',
        detail: `Refused. ${findings.map((finding) => finding.detail).join(', ')}. Nothing was written or indexed.`,
      },
      document: null,
      failure: null,
      wrote: false,
    }
  }
  if (decision === 'scan') {
    const failure: FailureRecord = {
      id,
      pdfPath: absolute,
      sourceSha256: sourceSha,
      reason: info.encrypted ? 'encrypted' : 'scan',
      detail: info.encrypted
        ? 'The PDF is encrypted and has no text layer.'
        : 'The text layer is missing or too thin to be the study. It was not indexed.',
      at: input.now,
    }
    return {
      receipt: { ...receiptBase, decision: 'scan', detail: failure.detail },
      document: null,
      failure,
      wrote: false,
    }
  }

  const directory = await mkdtemp(path.join(tmpdir(), 'hypothesis-approved-'))
  const snapshot = path.join(directory, 'source.pdf')
  const figureDir = path.join(directory, 'figures')
  let layout: LayoutDocument
  try {
    await writeFile(snapshot, bytes, { mode: 0o600, flag: 'wx' })
    await mkdir(figureDir, { mode: 0o700 })
    // Injection hooks operate only on the already screened immutable snapshot.
    if (input.info || input.extract) {
      const injectedInfo = input.info ? await input.info(snapshot) : await readPdfInfo(snapshot)
      const injectedXhtml = input.extract ? await input.extract(snapshot) : await extractBbox(snapshot)
      const injectedText = parseBbox(injectedXhtml).map((page) => page.words.map((word) => word.text).join(' ')).join('\n')
      if (classifyExtract(injectedText, info.pages, clinicalFindings([injectedInfo.title, injectedText].filter(Boolean).join('\n'))) !== 'study') {
        throw new Error('The PDF failed the extraction gate.')
      }
    }
    layout = input.layout ? await input.layout(snapshot, figureDir) : await runLayout(input.root, snapshot, figureDir)
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    const failure: FailureRecord = {
      id,
      pdfPath: absolute,
      reason: 'extractor_failed',
      detail: errorMessage(error),
      at: input.now,
    }
    return {
      receipt: { ...receiptBase, decision: 'error', detail: failure.detail },
      document: null,
      failure,
      wrote: false,
    }
  }

  try {
  const assembled = renderLayout(layout, poppler.length || info.pages)
  const dropped: string[] = []
  const pages = assembled.map((page) => {
    const source = poppler.find((item) => item.number === page.number)?.text ?? ''
    const kept = retainTextLayer(page.text, source)
    for (const fragment of kept.dropped) dropped.push(`p${page.number}: ${fragment}`)
    return { number: page.number, text: kept.text }
  })
  const fileName = path.basename(absolute)
  // The gate has passed, so the DOI may leave this machine. Nothing else does.
  const firstPages = poppler.slice(0, 2).map((page) => page.text).join('\n')
  const known = input.approvedCitation?.doi
  const found = await (input.lookup ?? lookupPaper)(known ? [known] : ownDois(metadata, firstPages), firstPages)
  const details = paperDetails(found, input, existing ? await readRecord(input.root, existing.id) : null)
  const title = input.approvedTitle?.trim() ?? details.title ?? studyTitle({ layout, pdfTitle: info.title, fileName })
  if (!existing) id = studyName(input.root, { title, author: details.authors[0]?.family, published: details.published }, input.manifest)
  let previous: Record<string, unknown> | undefined
  // An older flat study stays flat, so nothing is left behind here.
  const folder = !existing || existing.markdownPath === studyMarkdownPath(input.root, id)
  const markdownPath = folder ? studyMarkdownPath(input.root, id) : legacyMarkdownPath(input.root, id)
  // Approved bytes arrive under a name that is never written, so keep what an existing study records.
  const sourcePath = input.verifiedBytes && existing ? existing.importedFrom ?? existing.pdfPath : absolute
  const pdfPath = folder ? studyPdfPath(input.root, id) : sourcePath
  if (existing) {
    try {
      previous = parseFrontmatter(await readFile(markdownPath, 'utf8'))?.data
    } catch {
      previous = undefined
    }
  }
  const writtenMethod = layoutMethod(layout.tool)
  const built = studyDocument({
    id,
    title,
    pdfPath,
    fileName,
    sourceSha,
    bytes: bytes.length,
    pages,
    method: writtenMethod,
    poppler: toolchain.pdftotext,
    layout: layout.version,
    previous,
    approvedCitation: input.approvedCitation,
    now: input.now,
  })
  const figures = path.join(studyDir(input.root, id), 'figures')
  try {
    if (folder) await writeText(pdfPath, bytes)
    await copyFigures(layout, figureDir, figures)
    await writeText(markdownPath, built.markdown)
    if (folder) {
      await writeRecord(input.root, id, {
        ...details,
        title,
        source: { pdfSha256: sourceSha, bytes: bytes.length, pages: pages.length },
        conversion: { method: writtenMethod, poppler: toolchain.pdftotext, layout: layout.version },
      })
    }
  } catch (error) {
    // A new study that could not be written completely leaves nothing behind. Its name was unused.
    if (!existing) await rm(studyDir(input.root, id), { recursive: true, force: true })
    throw error
  }
  const document: ManifestDocument = {
    id,
    pdfPath,
    ...(folder && sourcePath !== pdfPath ? { importedFrom: sourcePath } : {}),
    sourceSha256: sourceSha,
    version: built.frontmatter.version,
    method: writtenMethod,
    assemblyRevision: ASSEMBLY_REVISION,
    markdownPath,
    title,
    updatedAt: input.now,
  }
  const miss = dropped.length === 0 ? '' : ` ${dropped.length} fragment(s) were left out because they are not in the text layer.`
  const imagePages = layout.pageImages ?? []
  const images = imagePages.length === 0 ? '' : ` ${pageList(imagePages)} had no usable text and ${imagePages.length === 1 ? 'was' : 'were'} kept as an image. The clinical data check could not read ${imagePages.length === 1 ? 'it' : 'them'}.`
  return {
    receipt: {
      ...receiptBase,
      id,
      title,
      decision: 'study',
      ...(imagePages.length ? { imagePages } : {}),
      detail: toolchain.qmd
        ? `Assembled from the PDF text layer.${miss}${images} qmd will index it.`
        : `Assembled from the PDF text layer.${miss}${images} qmd is not installed, so bots cannot search it yet.`,
    },
    document,
    failure: null,
    wrote: true,
  }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export function validateCitation(value: ApprovedCitation): ApprovedCitation {
  const invalid = () => new Error('The approved citation could not pass validation.')
  if (!value || typeof value !== 'object' || typeof value.url !== 'string') throw invalid()
  const url = value.url.trim()
  let parsed: URL
  try { parsed = new URL(url) } catch { throw invalid() }
  if (url.length > 2048 || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw invalid()
  const check = (field: unknown, max: number): string | undefined => {
    if (field === undefined) return undefined
    if (typeof field !== 'string' || field.length > max || /[\x00-\x1f\x7f]/.test(field)) throw invalid()
    const trimmed = field.trim()
    if (!trimmed || clinicalFindings(trimmed).length) throw invalid()
    let decoded = trimmed
    try { decoded = decodeURIComponent(trimmed) } catch { /* A literal percent is valid metadata. */ }
    if (clinicalFindings(decoded).length) throw invalid()
    return trimmed
  }
  check(url, 2048)
  const doi = check(value.doi, 193)?.toLowerCase()
  const pmid = check(value.pmid, 12)
  if (doi && !/^10\.\d{4,9}\/[a-z0-9._;()/:+-]{1,180}$/.test(doi)) throw invalid()
  if (pmid && !/^\d{1,12}$/.test(pmid)) throw invalid()
  const source = check(value.source, 200)
  const publishedAt = check(value.publishedAt, 100)
  const { provider, version } = value
  if (provider !== undefined && provider !== 'unpaywall' && provider !== 'openalex') throw invalid()
  if (version !== undefined && !['published', 'accepted', 'submitted', 'unknown'].includes(version)) throw invalid()
  const retrievedAt = check(value.retrievedAt, 10)
  if (retrievedAt && (!/^\d{4}-\d{2}-\d{2}$/.test(retrievedAt) || !Number.isFinite(Date.parse(retrievedAt)) || new Date(retrievedAt).toISOString().slice(0, 10) !== retrievedAt)) throw invalid()
  const license = check(value.license, 32)?.toLowerCase()
  if (license && !/^(?:cc0|cc-by(?:-nc)?(?:-nd|-sa)?|public-domain|publisher-specific-oa|other-oa)(?:-\d\.\d)?$/.test(license)) throw invalid()
  return {
    url, ...(doi && { doi }), ...(pmid && { pmid }), ...(source && { source }), ...(publishedAt && { publishedAt }),
    ...(provider && { provider }), ...(version && { version }), ...(license && { license }), ...(retrievedAt && { retrievedAt }),
  }
}

function sameCitation(previous: unknown, next: ApprovedCitation): boolean {
  if (!previous || typeof previous !== 'object') return false
  const record = previous as Record<string, unknown>
  return record.url === next.url && record.doi === next.doi && record.pmid === next.pmid && record.source === next.source && record.publishedAt === next.publishedAt &&
    record.provider === next.provider && record.version === next.version && record.license === next.license && record.retrievedAt === next.retrievedAt
}

const pageList = (pages: number[]) => `${pages.length === 1 ? 'Page' : 'Pages'} ${pages.join(', ')}`

function slugFor(absolute: string, relativeTo: string | undefined, manifest: Manifest): string {
  const base = relativeTo ? path.relative(relativeTo, absolute) : path.basename(absolute)
  return uniqueSlug(slugifyPath(base), new Set(Object.keys(manifest.documents)))
}

export function studyName(root: string, input: Parameters<typeof paperName>[0], manifest: Manifest): string {
  const base = paperName(input)
  const taken = new Set(Object.keys(manifest.documents))
  let name = uniqueSlug(base, taken)
  while (existsSync(studyDir(root, name)) || existsSync(legacyMarkdownPath(root, name))) {
    taken.add(name)
    name = uniqueSlug(base, taken)
  }
  return name
}

/** What the lookup found, else what this study already records, with any typed correction on top. */
function paperDetails(found: PaperDetails | null, input: ImportPdfInput, previous: PaperDetails | null): PaperDetails {
  const base: PaperDetails = found ?? previous ?? { authors: [] }
  const author = input.approvedAuthor
  return {
    ...base,
    // A different first author means the record was wrong about who wrote this.
    authors: author && author !== base.authors[0]?.family ? [{ family: author }] : base.authors,
    published: input.approvedPublished ?? base.published ?? /^\d{4}(?:-\d{2}-\d{2})?/.exec(input.approvedCitation?.publishedAt ?? '')?.[0],
    doi: base.doi ?? input.approvedCitation?.doi,
    license: base.license ?? input.approvedCitation?.license,
  }
}

async function copyFigures(layout: LayoutDocument, figureDir: string, destDir: string): Promise<void> {
  const names = new Set<string>()
  for (const region of layout.regions) {
    if (!region.image) continue
    const name = path.basename(region.image)
    if (/^p\d+-\d+\.png$/.test(name)) names.add(name)
  }
  if (names.size === 0) return
  await mkdir(destDir, { recursive: true })
  for (const name of names) {
    const source = path.join(figureDir, name)
    const info = await stat(source).catch(() => null)
    if (!info?.isFile()) continue
    await cp(source, path.join(destDir, name))
  }
}

function emptyReceipt(pdfPath: string, toolchain: Toolchain, at: string): Receipt {
  return {
    at,
    pdfPath,
    id: null,
    sha256: null,
    pages: null,
    title: null,
    decision: 'error',
    findings: [],
    toolchain,
    detail: '',
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function listPdfs(target: string): Promise<{ root: string; files: string[] }> {
  const info = await stat(target)
  if (info.isFile()) return { root: path.dirname(target), files: [path.resolve(target)] }
  const files: string[] = []
  const { readdir } = await import('node:fs/promises')
  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) files.push(full)
    }
  }
  await walk(target)
  files.sort()
  return { root: path.resolve(target), files }
}
