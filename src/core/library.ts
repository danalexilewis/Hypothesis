import path from 'node:path'
import { withLibraryMutation } from './library-mutation'
import { existsSync } from 'node:fs'
import { RECOGNIZER_VERSION } from './gate'
import { referencesDir } from './paths'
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
  return withLibraryMutation(root, () => ingestPathLocked(root, target, now))
}

async function ingestPathLocked(root: string, target: string, now: string): Promise<Receipt[]> {
  const manifest = await loadManifest(root)
  const failures = await loadFailures(root)
  const { root: scanRoot, files: found } = await listPdfs(target)
  // The library's own copies are already imported.
  const files = found.filter((file) => !file.startsWith(path.resolve(referencesDir(root)) + path.sep))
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
      const nextFailures = failures.filter((failure) => failure.pdfPath !== path.resolve(file) && failure.pdfPath !== result.document?.pdfPath)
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

// QMD uses one configured index per process. Serialize different roots, while
// coalescing callers for the same root into the same in-flight rebuild.
const reindexes = new Map<string, Promise<IndexStatus>>()
let reindexTail: Promise<void> = Promise.resolve()

export async function reindex(root: string, reason: IndexStatus['reason'], now = new Date().toISOString()): Promise<IndexStatus> {
  const key = path.resolve(root)
  const existing = reindexes.get(key)
  if (existing) return existing
  const pending = reindexTail.then(() => reindexStable(key, reason, now)).finally(() => {
    if (reindexes.get(key) === pending) reindexes.delete(key)
  })
  reindexes.set(key, pending)
  reindexTail = pending.then(() => undefined, () => undefined)
  return pending
}

async function reindexStable(root: string, reason: IndexStatus['reason'], now: string): Promise<IndexStatus> {
  let result: IndexStatus | undefined
  // If content changes during an update, retry rather than describing the old
  // snapshot as current. Bound retries so active editing cannot stall forever.
  for (let attempt = 0; attempt < 3; attempt++) {
    result = await reindexInner(root, reason, now)
    if (!result.ok || result.fingerprint === await fingerprintContent(root)) return result
  }
  const stale: IndexStatus = { ...result!, ok: false, detail: 'The library changed while search was updating. Try the search again.' }
  await saveIndexStatus(root, stale)
  return stale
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
