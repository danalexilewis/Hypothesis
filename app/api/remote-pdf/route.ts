import { researchCitation } from '../../../src/core/research-citation'
import { RemotePapers } from '../../../src/core/remote-pdf'
import { ingestApprovedPdf } from '../../../src/core/approved-import'
import { hypothesisRoot } from '../../../src/core/paths'
import { clinicalFindings } from '../../../src/core/gate'
import { changeDiscovery, readDiscoveries } from '../../../src/core/discoveries'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
type Context = { researchKey?: unknown; discoveryKey?: string; approvedTitle?: string; url: string; expires: number }
const state = globalThis as typeof globalThis & { hypothesisRemotePapers?: RemotePapers; hypothesisRemoteContexts?: Map<string, Context> }
const papers = state.hypothesisRemotePapers ??= new RemotePapers()
const contexts = state.hypothesisRemoteContexts ??= new Map<string, Context>()
async function validContext(context: Context) {
  if (context.approvedTitle !== undefined && (!context.approvedTitle.trim() || context.approvedTitle.length > 1000 || clinicalFindings(context.approvedTitle).length)) return false
  if (context.researchKey !== undefined) {
    const citation = researchCitation(context.researchKey, context.approvedTitle)
    return context.discoveryKey === undefined && !!context.approvedTitle && !!citation && citation.url === context.url
  }
  if (context.discoveryKey === undefined) return true
  if (!/^[a-f0-9]{64}$/.test(context.discoveryKey) || !context.approvedTitle) return false
  const { items } = await readDiscoveries(hypothesisRoot())
  return items.some((item) => item.key === context.discoveryKey && item.url === context.url && item.title === context.approvedTitle)
}
export async function POST(request: Request) {
  try {
    const body = await request.json()
    if (body.action === 'preview' && typeof body.url === 'string' && body.url.length <= 2048 && (body.discoveryKey === undefined || typeof body.discoveryKey === 'string') && (body.approvedTitle === undefined || typeof body.approvedTitle === 'string')) {
      const context: Context = { researchKey: body.researchKey, discoveryKey: body.discoveryKey, approvedTitle: body.approvedTitle, url: body.url, expires: Date.now() + 15 * 60_000 }
      if (!await validContext(context)) return Response.json({ status: 'error', message: 'The finding or its title changed. Return to the finding and try again.' })
      const article = researchCitation(context.researchKey)
      const result = await papers.preview(article?.pmid && !article.url.startsWith('https://pmc.ncbi.nlm.nih.gov/') ? 'https://pubmed.ncbi.nlm.nih.gov/' + article.pmid + '/' : body.url)
      if (result.status === 'ready') {
        contexts.set(result.token, context)
        const timer = setTimeout(() => contexts.delete(result.token), 15 * 60_000); timer.unref?.()
      }
      return Response.json(result)
    }
    if (body.action === 'discard' && typeof body.token === 'string') {
      contexts.delete(body.token)
      papers.discard(body.token)
      return Response.json({ status: 'discarded' })
    }
    if (body.action === 'approve' && typeof body.token === 'string' && /^[a-f0-9]{64}$/.test(body.token)) {
      const context = contexts.get(body.token)
      contexts.delete(body.token)
      if (!context || context.expires <= Date.now()) return Response.json({ status: 'expired', message: 'Preview expired. Find the PDF again.' })
      if (!await validContext(context)) return Response.json({ status: 'error', message: 'The finding or its title changed. Return to the finding and preview again.' })
      const root = hypothesisRoot()
      const finding = context.discoveryKey ? (await readDiscoveries(root)).items.find(item => item.key === context.discoveryKey) : undefined
      const citation = researchCitation(context.researchKey) ?? (finding ? { url: finding.url, ...(finding.doi && { doi: finding.doi }), ...(finding.pmid && { pmid: finding.pmid }), ...(finding.source ? { source: finding.source } : {}), ...(finding.publishedAt ? { publishedAt: finding.publishedAt } : {}) } : undefined)
      const result = await papers.approve(body.token, (bytes) => ingestApprovedPdf(root, bytes, context.approvedTitle, citation))
      if (result.status !== 'approved') return Response.json(result)
      if (!['study', 'unchanged'].includes(result.result.decision)) return Response.json({ status: 'error', message: 'This PDF could not be added. Choose a local PDF instead.' })
      let reviewSaved = true
      if (context.discoveryKey) {
        try { await changeDiscovery(root, { key: context.discoveryKey, action: 'accept' }) } catch { reviewSaved = false }
      }
      return Response.json({ status: 'approved', result: { decision: result.result.decision, id: result.result.id, reviewSaved } })
    }
    return Response.json({ status: 'error', message: 'Invalid request.' }, { status: 400 })
  } catch { return Response.json({ status: 'error', message: 'Could not process this request.' }, { status: 400 }) }
}
