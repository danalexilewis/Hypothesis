import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../../app/api/reference-review/route'
import { studyDocument } from './document'
import { sha256 } from './paths'
import { readReferenceGraph } from './reference-graph'
import { changeReview, readReviews } from './reference-reviews'
import { emptyManifest, saveManifest } from './store'

let root: string
let manifest: ReturnType<typeof emptyManifest>
const question = 'Alpine ecology'
const doi = '10.9999/vale'
const workId = 'doi:' + doi

async function paper(id: string, text: string) {
  const markdownPath = path.join(root, id + '.md')
  const sourceSha256 = sha256(text)
  const pdfPath = path.join(root, id + '.pdf')
  const method = 'poppler'
  const { markdown } = studyDocument({
    id,
    title: id,
    pdfPath,
    fileName: id + '.pdf',
    sourceSha: sourceSha256,
    bytes: text.length,
    pages: [{ number: 1, text }],
    method,
    poppler: null,
    previous: undefined,
    now: '',
    approvedCitation: id === 'target' ? { doi, pmid: '123', url: 'https://example.org/test' } : undefined,
  })
  await writeFile(markdownPath, markdown)
  await writeFile(pdfPath, text)
  manifest.documents[id] = { id, title: id, pdfPath, markdownPath, sourceSha256, method, updatedAt: '', version: 1 }
  await saveManifest(root, manifest)
  return sourceSha256
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reference-review-'))
  manifest = emptyManifest()
  await paper('citing', 'Visits [1].\nReferences\n[1] Vale. PMID: 123')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

async function read(q = question, id = workId) {
  const graph = await readReferenceGraph(root)
  return (await readReviews(root, q, graph.works)).get(id)!
}

it('preserves private, question-specific decisions through approval, identifier resolution, rebuild and undo', async () => {
  const missing = 'pmid:123'
  const initial = await read(question, missing)
  expect(initial).toMatchObject({ state: 'unchecked', canUndo: false })
  const input = { question, workId: missing, revision: initial.revision }
  await expect(changeReview(root, { ...input, action: 'checked', sourceSha256: sha256('fake') })).rejects.toThrow()
  await changeReview(root, { ...input, action: 'later' })
  const sourceSha256 = await paper('target', 'Vale')
  const deferred = await read(' ALPINE   ecology ')
  expect(deferred.state).toBe('later')
  expect((await read('')).state).toBe('unchecked')
  const graph = await readReferenceGraph(root)
  const checked = await changeReview(root, {
    question,
    workId,
    action: 'checked',
    sourceSha256,
    revision: deferred.revision,
  })
  expect(checked).toMatchObject({ state: 'checked', canUndo: true })
  const file = path.join(root, 'library', 'reference-reviews.json')
  expect((await stat(file)).mode & 0o777).toBe(0o600)
  expect(await readFile(file, 'utf8')).not.toContain(question)
  await rm(path.join(root, 'library', 'reference-graph.json'))
  expect(await readReferenceGraph(root)).toEqual(graph)
  expect(await read()).toEqual(checked)
  // A fresh process has no access to the application's in-memory state.
  const reopened = execFileSync(process.execPath, [
    '--import',
    'tsx',
    '-e',
    `
      const { readReferenceGraph } = require('./src/core/reference-graph.ts')
      const { readReviews } = require('./src/core/reference-reviews.ts')
      const [root, question, id] = process.argv.slice(1)
      readReferenceGraph(root)
        .then(graph => readReviews(root, question, graph.works))
        .then(items => process.stdout.write(JSON.stringify(items.get(id))))
    `,
    root,
    question,
    workId,
  ])
  expect(JSON.parse(reopened.toString())).toEqual(checked)
  expect((await read('Second question')).state).toBe('unchecked')
  const undo = { question, workId, action: 'undo', revision: checked.revision }
  await changeReview(root, undo)
  expect(await read()).toMatchObject({ state: 'later', canUndo: false })
  await expect(changeReview(root, undo)).rejects.toThrow()
})

it('requires matching retained bytes and rechecks changed or missing originals even before reimport', async () => {
  const sourceSha256 = await paper('target', 'Version 1')
  const input = { question, workId, action: 'checked', revision: (await read()).revision }
  await expect(changeReview(root, input)).rejects.toThrow()
  await expect(changeReview(root, { ...input, sourceSha256: sha256('wrong') })).rejects.toThrow()
  const file = manifest.documents.target.pdfPath
  await writeFile(file, 'Changed')
  await expect(changeReview(root, { ...input, sourceSha256 })).rejects.toThrow()
  await writeFile(file, 'Version 1')
  const checked = await changeReview(root, { ...input, sourceSha256 })
  await writeFile(file, 'Changed')
  expect(await read()).toMatchObject({ state: 'unchecked', changed: true })
  await rm(file)
  expect(await read()).toMatchObject({ state: 'unchecked', changed: true })
  const replacement = await paper('target', 'Version 2')
  const stale = await read()
  expect(stale).toMatchObject({ state: 'unchecked', changed: true })
  await expect(
    changeReview(root, { ...input, sourceSha256: replacement, revision: checked.revision }),
  ).rejects.toThrow()
  await changeReview(root, { ...input, sourceSha256: replacement, revision: stale.revision })
  expect((await read()).state).toBe('checked')
  await changeReview(root, { question, workId, action: 'undo', revision: (await read()).revision })
  expect(await read()).toMatchObject({ state: 'unchecked', changed: true })
})

it('serializes overlapping decisions and keeps undo from making an old revision valid again', async () => {
  await paper('target', 'Vale')
  const input = { question, workId, action: 'later', revision: (await read()).revision }
  const results = await Promise.allSettled([changeReview(root, input), changeReview(root, input)])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  await changeReview(root, { ...input, action: 'undo', revision: (await read()).revision })
  expect(await read()).toMatchObject({ state: 'unchecked', canUndo: false })
  await expect(changeReview(root, input)).rejects.toThrow()
})

it('accepts local JSON updates only and rejects a revision from a different question', async () => {
  vi.stubEnv('HYPOTHESIS_ROOT', root)
  await paper('target', 'Vale')
  const revision = (await read()).revision
  function post(site: string, type: string, q = question) {
    return POST(
      new Request('http://localhost/api/reference-review', {
        method: 'POST',
        headers: { 'sec-fetch-site': site, 'content-type': type },
        body: JSON.stringify({ question: q, workId, revision, action: 'later' }),
      }),
    )
  }
  expect((await post('cross-site', 'application/json')).status).toBe(403)
  expect((await post('same-origin', 'text/plain')).status).toBe(403)
  expect((await post('same-origin', 'application/json', 'Other')).status).toBe(409)
  expect((await read()).state).toBe('unchecked')
  const response = await post('same-origin', 'application/json')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ review: await read() })
  expect((await read()).state).toBe('later')
})
