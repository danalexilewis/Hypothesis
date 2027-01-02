export interface ManifestDocument {
  id: string
  pdfPath: string
  sourcePath?: string
  sourceFormat?: 'markdown' | 'text' | 'docx'
  sourceSha256: string
  version: number
  method: string
  assemblyRevision?: number
  markdownPath: string
  /** Where a PDF study was imported from, once `pdfPath` is the library's own copy. */
  importedFrom?: string
  title: string
  updatedAt: string
}

export interface Manifest {
  version: 1
  documents: Record<string, ManifestDocument>
}

export interface FailureRecord {
  sourceSha256?: string
  id: string
  pdfPath: string
  reason: 'scan' | 'extractor_failed' | 'encrypted'
  detail: string
  at: string
}

export interface Receipt {
  at: string
  pdfPath: string
  id: string | null
  sha256: string | null
  pages: number | null
  title: string | null
  /** Pages kept as images because they had no usable text. */
  imagePages?: number[]
  decision: 'study' | 'scan' | 'refused' | 'unchanged' | 'error'
  findings: { rule: string; detail: string }[]
  toolchain: {
    pdftotext: string | null
    pdfinfo: string | null
    qmd: string | null
    recognizers: string
  }
  detail: string
}

export interface IndexStatus {
  lastIndexedAt: string | null
  fingerprint: string | null
  documents: number
  engine: 'qmd'
  index: 'hypothesis'
  reason: 'import' | 'load' | 'manual' | null
  ok: boolean
  detail: string | null
}

export interface QuoteSelector {
  type: 'TextQuoteSelector'
  exact: string
  prefix: string
  suffix: string
}

export interface QuoteRecord {
  id: string
  referenceId: string
  page: number
  selector: QuoteSelector
  sourceSha256: string
  contentSha256: string
}

export interface SavedHit {
  referenceId: string
  title: string
  snippet: string
  page: number | null
  at: string
}

export interface ProjectFile {
  quotes: QuoteRecord[]
  hits: SavedHit[]
}

export interface GraphNode {
  id: string
  title: string
  kind: 'reference' | 'note' | 'handbook' | 'project' | 'citation'
  href: string | null
}

export interface GraphEdge {
  from: string
  to: string
  kind: string
  origin: 'extracted' | 'manual' | 'quote'
}

export interface GraphFile {
  nodes: GraphNode[]
  edges: GraphEdge[]
}
