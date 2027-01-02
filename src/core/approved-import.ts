import { rm } from 'node:fs/promises'
import path from 'node:path'
import { withLibraryMutation } from './library-mutation'
import { clearAccess } from './reference-access'
import { importPdf } from './import'
import { reindex } from './library'
import { screenPdfBytes } from './preview'
import { sha256, studyDir } from './paths'
import { buildGraph, loadFailures, loadManifest, loadReceipts, saveFailures, saveManifest, saveReceipts } from './store'
import type { Receipt } from './types'
import type { ApprovedCitation } from './frontmatter'

// Serialize updates to the manifest and receipts made by this approval flow.
let pending: Promise<unknown> = Promise.resolve()

/** Import only the exact, already approved bytes, after screening them again. */
export function ingestApprovedPdf(root: string, bytes: Buffer, approvedTitle?: string, approvedCitation?: ApprovedCitation, canProceed: () => boolean = () => true, typed: { author?: string; published?: string } = {}): Promise<Receipt> {
  const immutable = Buffer.from(bytes)
  const citation = approvedCitation ? { ...approvedCitation } : undefined
  const work = pending.then(() => withLibraryMutation(root, () => ingest(root, immutable, approvedTitle, citation, canProceed, { ...typed })))
  pending = work.catch(() => undefined)
  return work
}

async function ingest(root: string, bytes: Buffer, approvedTitle: string | undefined, approvedCitation: ApprovedCitation | undefined, canProceed: () => boolean, typed: { author?: string; published?: string }): Promise<Receipt> {
  if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
  const screening = await screenPdfBytes(bytes)
  if (screening.status !== 'ready') throw new Error('This PDF did not pass the screening required for import.')
  if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
  // Only names the study. The bytes are kept inside its folder, and a
  // content-addressed name does not copy sensitive download filenames.
  const destination = path.join(root, 'Papers', `${sha256(bytes)}.pdf`)
  let added: string | undefined
  let committed = false
  try {
    const manifest = await loadManifest(root)
    const failures = await loadFailures(root)
    const now = new Date().toISOString()
    if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
    const imported = await importPdf({ root, pdfPath: destination, verifiedBytes: bytes, approvedTitle, approvedCitation, approvedAuthor: typed.author, approvedPublished: typed.published, manifest, now })
    if (!imported.document || !['study', 'unchanged'].includes(imported.receipt.decision)) return imported.receipt
    if (!manifest.documents[imported.document.id]) added = imported.document.id
    manifest.documents[imported.document.id] = imported.document
    await saveManifest(root, manifest)
    committed = true
    // Approval makes the work available even if indexing subsequently needs a retry.
    if (approvedCitation?.doi || approvedCitation?.pmid) await clearAccess(root, approvedCitation)
    await saveFailures(root, failures.filter(failure => failure.pdfPath !== destination))
    await saveReceipts(root, [imported.receipt, ...(await loadReceipts(root))])
    if (imported.wrote) await reindex(root, 'import', now)
    else await buildGraph(root)
    return imported.receipt
  } catch (error) {
    if (added && !committed) await rm(studyDir(root, added), { recursive: true, force: true })
    throw error
  }
}
