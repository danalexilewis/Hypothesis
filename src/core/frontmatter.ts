import { parse, stringify } from 'yaml'

export interface LinkRecord {
  target: string
  kind: string
  origin: 'extracted' | 'manual'
}

export interface VersionRecord {
  version: number
  source_sha256: string
  content_sha256: string
  method: string
  at: string
}

export interface ApprovedCitation {
  doi?: string
  pmid?: string
  url: string
  source?: string
  publishedAt?: string
  provider?: 'unpaywall' | 'openalex'
  retrievedAt?: string
  version?: 'published' | 'accepted' | 'submitted' | 'unknown'
  license?: string
}

export interface StudyFrontmatter {
  title: string
  id: string
  kind: 'reference'
  citation?: ApprovedCitation
  version: number
  source: {
    pdf: string
    sha256: string
    pages: number
    bytes: number
  }
  conversion: {
    method: string
    poppler: string | null
    layout?: string
    model?: string
    content_sha256: string
  }
  versions: VersionRecord[]
  links: LinkRecord[]
}

export function parseFrontmatter(file: string): { data: Record<string, unknown>; body: string } | null {
  // An external Markdown editor can add a BOM or use CRLF. Match the
  // delimiters without normalising any character of the source body.
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(file)
  if (!header) return null
  const data = parse(header[1]) as Record<string, unknown>
  return { data, body: file.slice(header[0].length) }
}

export function manualLinks(data: Record<string, unknown> | undefined): LinkRecord[] {
  const links = data?.links
  if (!Array.isArray(links)) return []
  return links.flatMap((link) => {
    if (!link || typeof link !== 'object') return []
    const record = link as Record<string, unknown>
    if (record.origin !== 'manual') return []
    if (typeof record.target !== 'string' || typeof record.kind !== 'string') return []
    return [{ target: record.target, kind: record.kind, origin: 'manual' as const }]
  })
}

export function emitDocument(frontmatter: StudyFrontmatter, body: string): string {
  const yaml = stringify(frontmatter, { lineWidth: 0, sortMapEntries: true }).trimEnd()
  return `---\n${yaml}\n---\n\n${body.trim()}\n`
}

const DOI = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/g
const WIKI = /\[\[([^\]]+)\]\]/g

export function extractedLinks(text: string): LinkRecord[] {
  const links: LinkRecord[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(DOI)) {
    const target = `doi:${match[0].replace(/[).,;]+$/, '')}`
    if (seen.has(target)) continue
    seen.add(target)
    links.push({ target, kind: 'doi', origin: 'extracted' })
  }
  for (const match of text.matchAll(WIKI)) {
    const target = match[1].trim()
    if (!target || seen.has(target)) continue
    seen.add(target)
    links.push({ target, kind: 'mention', origin: 'extracted' })
  }
  links.sort((a, b) => a.target.localeCompare(b.target))
  return links
}
