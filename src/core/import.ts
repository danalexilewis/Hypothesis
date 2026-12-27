import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseBbox } from './bbox'
import { studyDocument } from './document'
import { parseFrontmatter } from './frontmatter'
import { RECOGNIZER_VERSION, classifyExtract, clinicalFindings, type Toolchain } from './gate'
import { renderLayout, retainTextLayer, studyTitle, type LayoutDocument } from './layout'
import { LAYOUT_TOOL, commandVersion, extractBbox, layoutMethod, readPdfInfo, runLayout, which } from './pdfbin'
import { referencesDir, sha256, writeText } from './paths'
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

export async function importPdf(input: {
  root: string
  pdfPath: string
  relativeTo?: string
  manifest: Manifest
  now: string
  extract?: (file: string) => Promise<string>
  info?: (file: string) => Promise<{ title: string | null; pages: number; encrypted: boolean }>
  layout?: (file: string, figureDir: string) => Promise<LayoutDocument>
}): Promise<ImportResult> {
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
    bytes = await readFile(absolute)
  } catch (error) {
    return {
      receipt: { ...base, decision: 'error', detail: errorMessage(error) },
      document: null,
      failure: null,
      wrote: false,
    }
  }
  const sourceSha = sha256(bytes)
  const existing = Object.values(input.manifest.documents).find((document) => document.pdfPath === absolute)
  const method = layoutMethod(LAYOUT_TOOL)
  if (
    existing &&
    existing.sourceSha256 === sourceSha &&
    existing.method === method &&
    existing.assemblyRevision === ASSEMBLY_REVISION
  ) {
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
  try {
    info = input.info ? await input.info(absolute) : await readPdfInfo(absolute)
    xhtml = input.extract ? await input.extract(absolute) : await extractBbox(absolute)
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
  const id = existing?.id ?? slugFor(absolute, input.relativeTo, input.manifest)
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

  const figureDir = await mkdtemp(path.join(tmpdir(), 'hypothesis-layout-'))
  let layout: LayoutDocument
  try {
    layout = input.layout ? await input.layout(absolute, figureDir) : await runLayout(input.root, absolute, figureDir)
  } catch (error) {
    await rm(figureDir, { recursive: true, force: true })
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

  const assembled = renderLayout(layout, poppler.length || info.pages)
  const dropped: string[] = []
  const pages = assembled.map((page) => {
    const source = poppler.find((item) => item.number === page.number)?.text ?? ''
    const kept = retainTextLayer(page.text, source)
    for (const fragment of kept.dropped) dropped.push(`p${page.number}: ${fragment}`)
    return { number: page.number, text: kept.text }
  })
  const fileName = path.basename(absolute)
  const title = studyTitle({ layout, pdfTitle: info.title, pages, fileName })
  let previous: Record<string, unknown> | undefined
  const markdownPath = path.join(referencesDir(input.root), `${id}.md`)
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
    pdfPath: absolute,
    fileName,
    sourceSha,
    bytes: bytes.length,
    pages,
    method: writtenMethod,
    poppler: toolchain.pdftotext,
    layout: layout.version,
    previous,
    now: input.now,
  })
  await writeText(markdownPath, built.markdown)
  await copyFigures(layout, figureDir, path.join(referencesDir(input.root), id, 'figures'))
  await rm(figureDir, { recursive: true, force: true })
  const document: ManifestDocument = {
    id,
    pdfPath: absolute,
    sourceSha256: sourceSha,
    version: built.frontmatter.version,
    method: writtenMethod,
    assemblyRevision: ASSEMBLY_REVISION,
    markdownPath,
    title,
    updatedAt: input.now,
  }
  const miss = dropped.length === 0 ? '' : ` ${dropped.length} fragment(s) were left out because they are not in the text layer.`
  return {
    receipt: {
      ...receiptBase,
      title,
      decision: 'study',
      detail: toolchain.qmd
        ? `Assembled from the PDF text layer.${miss} qmd will index it.`
        : `Assembled from the PDF text layer.${miss} qmd is not installed, so bots cannot search it yet.`,
    },
    document,
    failure: null,
    wrote: true,
  }
}

function slugFor(absolute: string, relativeTo: string | undefined, manifest: Manifest): string {
  const base = relativeTo ? path.relative(relativeTo, absolute) : path.basename(absolute)
  const taken = new Set(Object.values(manifest.documents).map((document) => document.id))
  return uniqueSlug(slugifyPath(base), taken)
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
