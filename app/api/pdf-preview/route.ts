import { localReferenceCitation, researchCitation } from '@/src/core/research-citation'
import { ingestApprovedPdf } from '@/src/core/approved-import'
import { hypothesisRoot } from '@/src/core/paths'
import { PdfPreviews } from '@/src/core/preview'
import { proposeDetails } from '@/src/core/propose-details'
import { downloadFolder, downloadSignature, listDownloads, setDownloadFolder } from '@/src/core/download-folder'
import { clinicalFindings } from '@/src/core/gate'
import { changeDiscovery, readDiscoveries } from '@/src/core/discoveries'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Both operations use the same route so capabilities remain in one server process.
const previews = new PdfPreviews()

export async function POST(request: Request) {
  let input: { action?: unknown; path?: unknown; token?: unknown; offset?: unknown; title?: unknown; author?: unknown; published?: unknown; discovery?: unknown; researchKey?: unknown; workId?: unknown }
  try {
    input = await request.json()
  } catch {
    return Response.json({ status: 'error', message: 'Invalid request.' }, { status: 400 })
  }
  if (input.action === 'preview' && typeof input.path === 'string' && input.path.length <= 4096) {
    return Response.json(await previews.preview(input.path), { headers: { 'Cache-Control': 'no-store' } })
  }
  if (input.action === 'details' && typeof input.token === 'string' && /^[a-f0-9]{64}$/.test(input.token)) {
    const bytes = await previews.screenedBytes(input.token)
    const details = bytes ? await proposeDetails(hypothesisRoot(), bytes) : null
    const title = details?.title && !clinicalFindings(details.title).length ? details.title : null
    return Response.json({ ...details, title }, { headers: { 'Cache-Control': 'no-store' } })
  }
  if (input.action === 'approve' && typeof input.token === 'string' && /^[a-f0-9]{64}$/.test(input.token)) {
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (title.length > 1000 || clinicalFindings(title).length) {
      return Response.json({ status: 'error', message: 'Please check the paper title.' }, { status: 400 })
    }
    const author = typeof input.author === 'string' ? input.author.trim() : ''
    if (author.length > 100 || clinicalFindings(author).length) {
      return Response.json({ status: 'error', message: 'Please check the author name.' }, { status: 400 })
    }
    const published = typeof input.published === 'string' ? input.published.trim() : ''
    if (published && !/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(published)) {
      return Response.json({ status: 'error', message: 'Enter the publication date as YYYY, YYYY-MM or YYYY-MM-DD.' }, { status: 400 })
    }
    const key = typeof input.discovery === 'string' && /^[a-f0-9]{64}$/.test(input.discovery) ? input.discovery : undefined
    if (input.discovery && !key) return Response.json({ status: 'error', message: 'Finding not available.' }, { status: 400 })
    const finding = key ? (await readDiscoveries(hypothesisRoot())).items.find(item => item.key === key) : undefined
    if (key && !finding) {
      return Response.json({ status: 'error', message: 'This finding is no longer available.' }, { status: 400 })
    }
    const research = researchCitation(input.researchKey)
    if (input.researchKey !== undefined && (!research || key)) {
      return Response.json({ status: 'error', message: 'Search again to refresh this article before approval.' }, { status: 400 })
    }
    const local = input.workId !== undefined && !key && !research
      ? await localReferenceCitation(hypothesisRoot(), input.workId)
      : undefined
    if (input.workId !== undefined && !local) {
      return Response.json({ status: 'error', message: 'The cited work changed. Refresh and try again.' }, { status: 400 })
    }
    const citation = local ?? research ?? (finding && !finding.url.startsWith('magnet:') ? { url: finding.url, ...(finding.doi && { doi: finding.doi }), ...(finding.pmid && { pmid: finding.pmid }), ...(finding.source ? { source: finding.source } : {}), ...(finding.publishedAt ? { publishedAt: finding.publishedAt } : {}) } : undefined)
    const result = await previews.approve(input.token, bytes => ingestApprovedPdf(hypothesisRoot(), bytes, title || undefined, citation, undefined, { author: author || undefined, published: published || undefined }))
    let reviewSaved = true
    if (key && result.status === 'approved' && ['study', 'unchanged'].includes(result.result.decision)) {
      try { await changeDiscovery(hypothesisRoot(), { key, action: 'accept' }) } catch { reviewSaved = false }
    }
    return Response.json({ ...result, reviewSaved }, {
      headers: { 'Cache-Control': 'no-store' },
    })
  }
  if (input.action === 'folder') {
    return Response.json({ folder: await downloadFolder(hypothesisRoot()) }, { headers: { 'Cache-Control': 'no-store' } })
  }
  if (input.action === 'set-folder' && typeof input.path === 'string') {
    try {
      await setDownloadFolder(hypothesisRoot(), input.path)
      return Response.json({ status: 'saved' })
    } catch {
      return Response.json({ status: 'error', message: 'Choose an existing folder.' }, { status: 400 })
    }
  }
  if (input.action === 'list' && (input.offset === undefined || (Number.isInteger(input.offset) && Number(input.offset) >= 0 && Number(input.offset) <= 100_000))) {
    try {
      return Response.json(await listDownloads(hypothesisRoot(), previews, Number(input.offset ?? 0)), { headers: { 'Cache-Control': 'no-store' } })
    } catch {
      return Response.json({ status: 'error', message: 'The downloads folder could not be read. Choose another folder.' }, { status: 400 })
    }
  }
  if (input.action === 'signature') {
    try { return Response.json({ signature: await downloadSignature(hypothesisRoot()) }, { headers: { 'Cache-Control': 'no-store' } }) }
    catch { return Response.json({ status: 'error', message: 'The downloads folder could not be read.' }, { status: 400 }) }
  }
  return Response.json({ status: 'error', message: 'Invalid request.' }, { status: 400 })
}
