export type Provider = 'openalex' | 'unpaywall'
export type ResearchStatus = Record<Provider, 'ready' | 'missing' | 'locked'> & { canSave: boolean }
export type PaperCopy = {
  id: string
  provider: Provider
  host: string
  version: 'published' | 'accepted' | 'submitted' | 'unknown'
  license?: string
  downloadable: boolean
  landing?: string
  metered?: boolean
}
export type CopyResult = { copies: PaperCopy[]; errors: string[] }
declare global {
  interface Window {
    hypothesisResearch?: {
      libraryLink(action: 'read' | 'save' | 'forget', value?: string): Promise<string | null>
      settings(
        action: 'status' | 'save' | 'forget',
        provider?: Provider,
        value?: string,
      ): Promise<{ status: ResearchStatus; error?: string }>
      lookup(target: { doi?: string; pmid?: string }, sources: Provider[]): Promise<CopyResult>
      pdf(
        action: 'preview' | 'approve' | 'discard',
        id: string,
      ): Promise<
        | { status: 'ready'; token: string; title: string | null; abstract: string | null; pages: number }
        | { status: 'approved'; result: { id: string; decision: string }; reviewSaved?: boolean }
        | { status: 'error' | 'refused' | 'discarded'; message?: string }
      >
    }
  }
}
