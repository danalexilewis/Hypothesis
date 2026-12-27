import { sha256 } from './paths'
import type { AssembledPage } from './bbox'
import {
  emitDocument,
  extractedLinks,
  manualLinks,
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

export function pageText(body: string, page: number): string | null {
  const marker = `## Page ${page}`
  const start = body.indexOf(marker)
  if (start < 0) return null
  const after = body.indexOf('\n## Page ', start + marker.length)
  const section = after < 0 ? body.slice(start) : body.slice(start, after)
  return section.replace(/^## Page \d+\n+/, '').trim()
}
