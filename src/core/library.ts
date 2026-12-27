import path from 'node:path'
import { existsSync } from 'node:fs'
import { RECOGNIZER_VERSION } from './gate'
import { importPdf, listPdfs } from './import'
import { qmdAvailable, qmdUpdate } from './qmd'
import {
  buildGraph,
  fingerprintContent,
  loadFailures,
  loadIndexStatus,
  loadManifest,
  loadReceipts,
  saveFailures,
  saveIndexStatus,
  saveManifest,
  saveReceipts,
} from './store'
import type { FailureRecord, IndexStatus, Receipt } from './types'

export async function ingestPath(root: string, target: string, now = new Date().toISOString()): Promise<Receipt[]> {
  const manifest = await loadManifest(root)
  const failures = await loadFailures(root)
  const { root: scanRoot, files } = await listPdfs(target)
  if (files.length === 0) {
    const receipt: Receipt = {
      at: now,
      pdfPath: path.resolve(target),
      id: null,
      sha256: null,
      pages: null,
      title: null,
      decision: 'error',
      findings: [],
      toolchain: { pdftotext: null, pdfinfo: null, qmd: null, recognizers: RECOGNIZER_VERSION },
      detail: 'No PDF files were found at that path.',
    }
    await saveReceipts(root, [receipt, ...(await loadReceipts(root))])
    return [receipt]
  }
  const receipts: Receipt[] = []
  let wrote = false
  for (const file of files) {
    const result = await importPdf({ root, pdfPath: file, relativeTo: scanRoot, manifest, now })
    receipts.push(result.receipt)
    if (result.document) {
      manifest.documents[result.document.id] = result.document
      wrote = wrote || result.wrote
      const nextFailures = failures.filter((failure) => failure.pdfPath !== result.document?.pdfPath)
      failures.length = 0
      failures.push(...nextFailures)
    }
    if (result.receipt.decision === 'refused') {
      const stale = failures.findIndex(failure => failure.pdfPath === path.resolve(file))
      if (stale >= 0) failures.splice(stale, 1)
    }
    if (result.failure) upsertFailure(failures, result.failure)
  }
  await saveManifest(root, manifest)
  await saveFailures(root, failures)
  await saveReceipts(root, [...receipts].reverse().concat(await loadReceipts(root)))
  if (wrote) await reindex(root, 'import', now)
  else await buildGraph(root)
  return receipts
}

function upsertFailure(failures: FailureRecord[], failure: FailureRecord): void {
  const index = failures.findIndex((item) => item.pdfPath === failure.pdfPath)
  if (index >= 0) failures[index] = failure
  else failures.push(failure)
}

let reindexLock: Promise<IndexStatus> | null = null

export async function reindex(root: string, reason: IndexStatus['reason'], now = new Date().toISOString()): Promise<IndexStatus> {
  if (reindexLock) return reindexLock
  reindexLock = reindexInner(root, reason, now).finally(() => {
    reindexLock = null
  })
  return reindexLock
}

async function reindexInner(root: string, reason: IndexStatus['reason'], now: string): Promise<IndexStatus> {
  const fingerprint = await fingerprintContent(root)
  const previous = await loadIndexStatus(root)
  await buildGraph(root)
  if (!(await qmdAvailable())) {
    const status: IndexStatus = {
      ...previous,
      fingerprint,
      lastIndexedAt: previous.lastIndexedAt,
      documents: Object.keys((await loadManifest(root)).documents).length,
      reason,
      ok: false,
      detail: 'qmd is not installed. The markdown is on disk. Bots cannot search until qmd is on PATH.',
    }
    await saveIndexStatus(root, status)
    return status
  }
  try {
    await qmdUpdate(root)
  } catch (error) {
    const status: IndexStatus = {
      ...previous,
      fingerprint,
      documents: Object.keys((await loadManifest(root)).documents).length,
      reason,
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    }
    await saveIndexStatus(root, status)
    return status
  }
  const status: IndexStatus = {
    lastIndexedAt: now,
    fingerprint,
    documents: Object.keys((await loadManifest(root)).documents).length,
    engine: 'qmd',
    index: 'hypothesis',
    reason,
    ok: true,
    detail: null,
  }
  await saveIndexStatus(root, status)
  return status
}

export async function ensureIndex(root: string, now = new Date().toISOString()): Promise<{ status: IndexStatus; rebuilt: boolean }> {
  if (process.env.HYPOTHESIS_SKIP_INDEX === '1') {
    return { status: await loadIndexStatus(root), rebuilt: false }
  }
  const fingerprint = await fingerprintContent(root)
  const previous = await loadIndexStatus(root)
  const state = process.env.HYPOTHESIS_STATE_DIR
  const ready = !state || (existsSync(path.join(state, 'cache', 'qmd', 'hypothesis.sqlite')) &&
    existsSync(path.join(state, 'config', 'hypothesis.yml')))
  if (ready && previous.ok && previous.fingerprint === fingerprint) return { status: previous, rebuilt: false }
  const status = await reindex(root, 'load', now)
  return { status, rebuilt: true }
}
