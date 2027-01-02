import { mkdir, open, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { withLibraryMutation } from './library-mutation'
import { clearAccess } from './reference-access'
import { importPdf } from './import'
import { reindex } from './library'
import { screenPdfBytes } from './preview'
import { sha256 } from './paths'
import { buildGraph, loadFailures, loadManifest, loadReceipts, saveFailures, saveManifest, saveReceipts } from './store'
import type { Receipt } from './types'
import type { ApprovedCitation } from './frontmatter'

// Serialize updates to the manifest and receipts made by this approval flow.
let pending: Promise<unknown> = Promise.resolve()

/** Import only the exact, already approved bytes, after screening them again. */
export function ingestApprovedPdf(root: string, bytes: Buffer, approvedTitle?: string, approvedCitation?: ApprovedCitation, canProceed: () => boolean = () => true): Promise<Receipt> {
  const immutable = Buffer.from(bytes)
  const citation = approvedCitation ? { ...approvedCitation } : undefined
  const work = pending.then(() => withLibraryMutation(root, () => ingest(root, immutable, approvedTitle, citation, canProceed)))
  pending = work.catch(() => undefined)
  return work
}

async function ingest(root: string, bytes: Buffer, approvedTitle: string | undefined, approvedCitation: ApprovedCitation | undefined, canProceed: () => boolean): Promise<Receipt> {
  if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
  const screening = await screenPdfBytes(bytes)
  if (screening.status !== 'ready') throw new Error('This PDF did not pass the screening required for import.')
  if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
  const folder = path.join(root, 'Papers')
  await mkdir(folder, { recursive: true, mode: 0o700 })
  // A content-addressed name does not copy potentially sensitive download filenames.
  const destination = path.join(folder, `${sha256(bytes)}.pdf`)
  let created = false
  let committed = false
  try {
    if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
    try {
      const file = await open(destination, 'wx', 0o600)
      created = true
      try { await file.writeFile(bytes) } finally { await file.close() }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      if ((await stat(destination)).size !== bytes.length || sha256(await readFile(destination)) !== sha256(bytes)) throw new Error('The destination PDF does not match the approved file.')
    }
    const manifest = await loadManifest(root)
    const failures = await loadFailures(root)
    const now = new Date().toISOString()
    if (!canProceed()) throw new Error('Sharing stopped before the paper was added.')
    const imported = await importPdf({ root, pdfPath: destination, verifiedBytes: bytes, approvedTitle, approvedCitation, manifest, now })
    if (!imported.document || !['study', 'unchanged'].includes(imported.receipt.decision)) {
      if (created) await rm(destination, { force: true })
      return imported.receipt
    }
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
    if (created && !committed) await rm(destination, { force: true })
    throw error
  }
}
