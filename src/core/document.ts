import { sha256 } from './paths'
import { isUnpagedSource, unpagedSourceText } from './source-text'
import type { AssembledPage } from './bbox'
import {
  emitDocument,
  extractedLinks,
  manualLinks,
  type ApprovedCitation,
  type LinkRecord,
  type StudyFrontmatter,
  type VersionRecord,
} from './frontmatter'

export function provenanceQuote(input: {
  fileName: string
  id: string
  version: number
  method: string
  poppler: string | null
  sourceSha: string
}): string {
  const tool = input.poppler ? `poppler ${input.poppler}` : input.method
  return `> Provenance: [${input.fileName}](/pdfs/${input.id}) · version ${input.version} · ${input.method} · ${tool} · sha256 \`${input.sourceSha}\``
}

export function pageBody(pages: AssembledPage[]): string {
  return pages.map((page) => `## Page ${page.number}\n\n${page.text}`.trimEnd()).join('\n\n')
}

export function studyDocument(input: {
  id: string
  title: string
  pdfPath: string
  fileName: string
  sourceSha: string
  bytes: number
  pages: AssembledPage[]
  method: string
  poppler: string | null
  layout?: string
  model?: string
  previous: Record<string, unknown> | undefined
  approvedCitation?: ApprovedCitation
  now: string
}): { markdown: string; frontmatter: StudyFrontmatter; body: string } {
  const previousVersion = typeof input.previous?.version === 'number' ? input.previous.version : 0
  const version = previousVersion + 1
  const body = `${provenanceQuote({
    fileName: input.fileName,
    id: input.id,
    version,
    method: input.method,
    poppler: input.poppler,
    sourceSha: input.sourceSha,
  })}\n\n${pageBody(input.pages)}`
  const contentSha = sha256(body)
  const kept = manualLinks(input.previous)
  const links = mergeLinks(extractedLinks(body), kept)
  const priorVersions = Array.isArray(input.previous?.versions)
    ? (input.previous.versions as VersionRecord[])
    : []
  const frontmatter: StudyFrontmatter = {
    title: input.title,
    id: input.id,
    kind: 'reference',
    ...(input.approvedCitation ? { citation: input.approvedCitation } : input.previous?.citation && typeof input.previous.citation === 'object' ? { citation: input.previous.citation as ApprovedCitation } : {}),
    version,
    source: {
      pdf: input.pdfPath,
      sha256: input.sourceSha,
      pages: input.pages.length,
      bytes: input.bytes,
    },
    conversion: {
      method: input.method,
      poppler: input.poppler,
      ...(input.layout ? { layout: input.layout } : {}),
      ...(input.model ? { model: input.model } : {}),
      content_sha256: contentSha,
    },
    versions: [
      ...priorVersions,
      {
        version,
        source_sha256: input.sourceSha,
        content_sha256: contentSha,
        method: input.method,
        at: input.now,
      },
    ],
    links,
  }
  return { markdown: emitDocument(frontmatter, body), frontmatter, body }
}

function mergeLinks(extracted: LinkRecord[], manual: LinkRecord[]): LinkRecord[] {
  const manualTargets = new Set(manual.map((link) => link.target))
  return [...extracted.filter((link) => !manualTargets.has(link.target)), ...manual].sort((a, b) =>
    a.target.localeCompare(b.target),
  )
}

export function pageText(body: string, page: number, method = ''): string | null {
  if (isUnpagedSource(method)) return page === 1 ? unpagedSourceText(body, method) : null
  const sections = body.split(/\n(?=## Page \d+(?:\n|$))/)
  const section = sections.find(part => part.split('\n', 1)[0] === '## Page ' + page)
  return section == null ? null : section.replace(/^## Page \d+/, '').trim()
}
