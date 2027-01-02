import { repositoryHosts } from '../../tools/desktop/research/repositories.cjs'
import { ingestApprovedPdf } from './approved-import'
import type { ApprovedCitation } from './frontmatter'
import { validateCitation } from './import'
import { resolvedWorks } from './reference-trails'
import { RemotePapers } from './remote-pdf'

type Identity = Pick<ApprovedCitation, 'doi' | 'pmid'>
type Copy = Identity & Pick<ApprovedCitation, 'provider' | 'version' | 'license'> & { host: string }
type Request =
  | ({ action: 'validate' } & Identity)
  | { action: 'preview'; bytes: Buffer; copy: Copy }
  | { action: 'approve' | 'discard'; token: string }

const invalid = { status: 'error' as const, message: 'Unable to verify this copy. Find the article again.' }

// Never persist provider links, which can contain signed paths, credentials or tracking data.
function identity({ doi, pmid }: Identity) {
  if ((!doi && !pmid) || doi?.split('/').some(segment => segment === '.' || segment === '..')) throw new Error()
  const url = doi ? 'https://doi.org/' + encodeURIComponent(doi).replace('%2F', '/') : 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/'
  const citation = validateCitation({ doi, pmid, url })
  if (citation.doi !== doi || citation.pmid !== pmid) throw new Error()
  return citation
}

function provenance(copy: Copy) {
  const { host, provider, version, license } = copy
  const cache = provider === 'openalex' && host === 'content.openalex.org'
  if (!provider || !version || (!cache && !repositoryHosts.includes(host))) throw new Error()
  return validateCitation({
    ...identity(copy), source: host, provider, version, license,
    retrievedAt: new Date().toISOString().slice(0, 10),
  })
}

async function inLibrary(root: string, { doi, pmid }: Identity) {
  const works = await resolvedWorks(root)
  return works.some(work => (!doi || doi === work.doi) && (!pmid || pmid === work.pmid))
}

export function researchPdfHandler(root: string) {
  const papers = new RemotePapers<ApprovedCitation>()
  return async (request: Request) => {
    try {
      if (request.action === 'validate') return await inLibrary(root, identity(request)) ? { status: 'valid' as const } : invalid
      if (request.action === 'preview') {
        const citation = provenance(request.copy)
        if (!await inLibrary(root, citation)) return invalid
        return await papers.previewBytes(request.bytes, citation)
      }
      if (typeof request.token !== 'string') return invalid
      if (request.action === 'discard') {
        papers.discard(request.token)
        return { status: 'discarded' as const }
      }
      if (request.action !== 'approve') return invalid
      const approved = await papers.approve(request.token, async (bytes, citation) => {
        if (!await inLibrary(root, citation)) throw new Error()
        return ingestApprovedPdf(root, bytes, undefined, citation)
      })
      if (approved.status !== 'approved') return approved
      const { decision, id } = approved.result
      if (!id || (decision !== 'study' && decision !== 'unchanged')) return invalid
      return { status: 'approved' as const, result: { decision, id, reviewSaved: true } }
    } catch { return invalid }
  }
}

// Private parent/child channel only. This handler is never registered with Next.
export function listenForResearchPdfs(root: string) {
  const handle = researchPdfHandler(root)
  process.on('message', async (message: Request & { type: string; requestId: string }) => {
    if (message?.type !== 'research-pdf' || typeof message.requestId !== 'string') return
    if(message.action==='preview' && typeof message.bytes==='string') message.bytes=Buffer.from(message.bytes,'base64')
    const result = await handle(message)
    process.send?.({ type: 'research-pdf-result', requestId: message.requestId, result })
  })
}
