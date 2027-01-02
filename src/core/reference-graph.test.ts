import { localReferenceCitation } from './research-citation'
import { changeCrossrefMatch, changeMatch, readTrails, resolvedWorks } from './reference-trails'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { studyDocument } from './document'
import { sha256 } from './paths'
import { readReferenceGraph } from './reference-graph'
import { buildGraph, emptyManifest, saveManifest } from './store'

let root: string
let manifest: ReturnType<typeof emptyManifest>
const doi = '10.9999/field-study'
const cache = () => path.join(root, 'library', 'reference-graph.json')

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reference-graph-'))
  manifest = emptyManifest()
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function paper(id: string, text: string, citation?: { doi?: string; pmid?: string; url?: string }) {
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
    approvedCitation: citation && { url: 'https://example.org/test', ...citation },
  })
  await writeFile(markdownPath, markdown)
  manifest.documents[id] = { id, title: id, pdfPath, markdownPath, sourceSha256, method, updatedAt: '', version: 1 }
  await saveManifest(root, manifest)
  return markdown
}

it('backfills 10 distinct works and 27 exact locations, preserving counts when the target arrives', async () => {
  const texts = new Map<string, string>()
  for (let i = 0; i < 10; i++) {
    const text = 'Study ' + i + '\n🌲 Visits [7].\n'.repeat(i < 7 ? 3 : 2) + 'References\n[7] Vale. doi:' + doi
    await paper('study-' + i, text)
    texts.set('study-' + i, text)
  }
  const before = await readReferenceGraph(root)
  expect(before.works.find((w) => w.doi === doi)?.sourceIds).toEqual([])
  expect(before.references).toHaveLength(10)
  expect(before.references.flatMap((e) => e.mentions)).toHaveLength(27)
  for (const entry of before.references) {
    for (const span of [entry.span, ...entry.mentions]) {
      expect(texts.get(entry.sourceId)!.slice(span.start, span.start + span.length)).toBe(span.exact)
      expect(span.textSha256).toBe(sha256(span.exact))
    }
  }
  const original = await paper('target', 'Target\ndoi:' + doi + '\n[[study-1]]')
  const legacy = await buildGraph(root)
  expect(legacy.edges.filter((edge) => edge.to === 'doi:' + doi)).toHaveLength(10)
  expect(legacy.edges).toContainEqual({ from: 'target', to: 'study-1', origin: 'extracted', kind: 'mention' })
  const after = await readReferenceGraph(root)
  expect(after.works.find((w) => w.doi === doi)?.sourceIds).toEqual(['target'])
  expect(after.references).toEqual(before.references)
  await rm(cache())
  expect(await readReferenceGraph(root)).toEqual(after)
  expect(await readFile(manifest.documents.target.markdownPath, 'utf8')).toBe(original)
})

it('groups identical bytes and confirmed versions and counts each target once per marker', async () => {
  const body = 'Paper\nVisit [1, 2].\nReferences\n[1] Vale. doi:' + doi + '\n[2] Vale. PMID: 123'
  await paper('a', body)
  await paper('b', body, { doi: '10.1234/source' })
  await paper('c', 'Other ' + body, { doi: '10.1234/SOURCE' })
  await paper('d', 'Target', { doi, pmid: '123' })
  const graph = await readReferenceGraph(root)
  expect(graph.works.find((w) => w.doi === '10.1234/source')?.sourceIds).toEqual(['a', 'b', 'c'])
  expect(graph.references.map((r) => r.targetWorkId)).toEqual(['doi:' + doi, 'doi:' + doi])
  expect(graph.references.flatMap((r) => r.mentions)).toHaveLength(1)
})

it('keeps ambiguous DOI/PMID bridges, conflicting metadata and anonymous entries unresolved', async () => {
  await paper('a', 'References\n[1] Vale doi:' + doi + '\n[2] Unknown\n[3] PMID: 123\n[4] doi:10.1234/other')
  await paper('b', 'B', { doi, pmid: '123' })
  await paper('c', 'C', { doi, pmid: '456' })
  await paper('d', 'doi:10.1234/other', { doi: '10.1234/different' })
  const graph = await readReferenceGraph(root)
  expect(graph.references).toHaveLength(4)
  expect(graph.references.every((r) => r.status === 'needs-matching' && !r.mentions.length)).toBe(true)
  expect(new Set(graph.references.map((r) => r.targetWorkId)).size).toBe(4)
})

it('recovers a corrupt cache and drops stale projections and changed digests', async () => {
  const md = await paper('a', 'Visits [1].\nReferences\n[1] Example doi:' + doi)
  const graph = await readReferenceGraph(root)
  expect(graph.references).toHaveLength(1)
  await writeFile(cache(), 'invalid')
  expect(await readReferenceGraph(root)).toEqual(graph)
  await writeFile(manifest.documents.a.markdownPath, md.replace('Visits', 'Winter'))
  expect(await readReferenceGraph(root)).toMatchObject({ skipped: 1, references: [] })
  await writeFile(manifest.documents.a.markdownPath, md)
  expect(await readReferenceGraph(root)).toEqual(graph)
  manifest.documents.a.sourceSha256 = sha256('changed')
  await saveManifest(root, manifest)
  expect(await readReferenceGraph(root)).toMatchObject({ skipped: 1, references: [] })
})

it('ranks by distinct papers on the page, then library-wide, without inflating repeated references', async () => {
  const local = '[1] Local. doi:10.1234/local'
  const common = '[2] Common. doi:10.1234/common'
  const third = '[3] Third. PMID: 345'
  await paper(
    'first',
    ['Read [1, 2, 3, 4].', 'References', local, common, third, '[4] Another edition. doi:10.1234/local'].join('\n'),
  )
  await paper('second', 'Read [1].\nReferences\n' + local)
  for (let i = 0; i < 4; i++)
    await paper('outside' + i, 'Outside ' + i + '\nReferences\n' + common + '\n[9] Other PMID: 999')
  const { trails } = await readTrails(root, new Set(['first', 'second']))
  expect(trails.map((t) => [t.work.id, t.papers, t.total, t.mentions])).toEqual([
    ['doi:10.1234/local', 2, 2, 2],
    ['doi:10.1234/common', 1, 5, 1],
    ['pmid:345', 1, 1, 1],
  ])
})

it('recognises older approval URLs, retains manual matches across rebuilds and invalidates stale versions', async () => {
  await paper('a', 'Read [1,2,3].\nReferences\n[1] Unknown\n[2] PMID:123\n[3] doi:10.1234/old')
  await paper('b', 'Paper B', { url: 'https://pubmed.ncbi.nlm.nih.gov/123/' })
  await paper('c', 'Paper C', { url: 'https://doi.org/10.1234%2Fold' })
  const { trails } = await readTrails(root)
  expect(trails.filter((t) => t.state === 'available')).toHaveLength(2)
  const entry = trails.find((t) => t.state === 'unresolved')!.entries[0]
  const match = {
    entry: entry.id,
    sourceSha256: entry.sourceSha256,
    target: 'b',
    targetSha256: manifest.documents.b.sourceSha256,
  }
  await expect(changeMatch(root, { ...match, target: 'a', targetSha256: entry.sourceSha256 })).rejects.toThrow()
  await changeMatch(root, match)
  await rm(cache())
  const merged = (await readTrails(root)).trails
  expect(merged).toHaveLength(2)
  expect(merged.find((t) => t.work.pmid === '123')).toMatchObject({ mentions: 1, papers: 1 })
  await paper('b', 'Replaced B')
  expect((await readTrails(root)).trails.filter((t) => t.state === 'unresolved')).toHaveLength(1)
  await expect(changeMatch(root, match)).rejects.toThrow()
})

it('attaches only current missing bibliography identifiers for offline PDF approval', async () => {
  await paper('source', 'Study\nReferences\n[1] Vale. doi:' + doi + '\n[2] Fox. PMID: 123\n[3] Unidentified.')
  expect(await localReferenceCitation(root, 'doi:' + doi)).toEqual({ doi, url: 'https://doi.org/' + doi })
  expect(await localReferenceCitation(root, 'pmid:123')).toEqual({
    pmid: '123',
    url: 'https://pubmed.ncbi.nlm.nih.gov/123/',
  })
  expect(await localReferenceCitation(root, 'pmid:999')).toBeUndefined()
  await paper('target', 'Target\ndoi:' + doi)
  expect(await localReferenceCitation(root, 'doi:' + doi)).toBeUndefined()
  await paper('source', 'Study\nNo references.')
  expect(await localReferenceCitation(root, 'pmid:123')).toBeUndefined()
})

vi.mock('./crossref', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./crossref')>()),
  getCrossrefCandidate: (_root: string, _id: string, _sha: string, key: string) =>
    key === 'selected' ? { doi, title: 'Confirmed paper', authors: ['Not persisted'] } : undefined,
}))

it('reapplies Crossref matches after rebuild, combines locations on import and reverses only the selected entry', async () => {
  const original = await paper('a', 'Read [1].\nReferences\n[1] Ellis. An incomplete reference.')
  const before = await readReferenceGraph(root)
  const entry = before.references[0]
  const binding = { entry: entry.id, sourceSha256: entry.sourceSha256 }
  const workId = 'doi:' + doi
  await expect(changeCrossrefMatch(root, { ...binding, key: 'selected' })).resolves.toEqual({
    state: 'missing',
    workId,
  })
  await rm(cache())
  expect(await readReferenceGraph(root)).toEqual(before)
  expect((await resolvedWorks(root)).find((w) => w.id === workId)).toEqual({
    id: workId,
    doi,
    title: 'Confirmed paper',
    sourceIds: [],
  })
  expect((await readTrails(root)).trails[0].entries[0]).toEqual({
    ...entry,
    targetWorkId: workId,
    status: 'matched',
    crossref: doi,
  })
  expect(JSON.parse(await readFile(path.join(root, 'library/reference-matches.json'), 'utf8')).crossref).toEqual([
    { ...binding, doi, title: 'Confirmed paper' },
  ])
  await paper('b', 'Cites [1].\nReferences\n[1] Another citation. doi:' + doi)
  await paper('target', 'The paper', { doi })
  expect((await readTrails(root)).trails).toMatchObject([
    { state: 'available', papers: 2, mentions: 2, work: { id: workId, title: 'target', sourceIds: ['target'] } },
  ])
  await expect(changeCrossrefMatch(root, { ...binding, undoDoi: '10.1234/wrong' })).rejects.toThrow()
  await expect(changeCrossrefMatch(root, { ...binding, undoDoi: doi })).resolves.toEqual({
    state: 'unresolved',
    workId: entry.targetWorkId,
  })
  const after = (await readTrails(root)).trails
  expect(after.find((t) => t.state === 'unresolved')?.entries).toEqual([entry])
  expect(after.find((t) => t.state === 'available')).toMatchObject({ papers: 1, mentions: 1 })
  expect(await readFile(manifest.documents.a.markdownPath, 'utf8')).toBe(original)
  await expect(changeCrossrefMatch(root, { ...binding, key: 'selected' })).resolves.toEqual({
    state: 'available',
    workId,
  })
})

it('rejects stale or overlapping decisions and preserves existing manual matches', async () => {
  await paper('a', 'Read [1,2].\nReferences\n[1] Unknown\n[2] Other')
  await paper('b', 'Local match')
  const [first, second] = (await readReferenceGraph(root)).references
  const manual = {
    entry: first.id,
    sourceSha256: first.sourceSha256,
    target: 'b',
    targetSha256: manifest.documents.b.sourceSha256,
  }
  await writeFile(path.join(root, 'library/reference-matches.json'), JSON.stringify({ version: 1, matches: [manual] }))
  const selection = { entry: second.id, sourceSha256: second.sourceSha256, key: 'selected' }
  await expect(changeCrossrefMatch(root, { ...selection, entry: first.id })).rejects.toThrow()
  await expect(changeCrossrefMatch(root, { ...selection, key: 'expired' })).rejects.toThrow()
  await expect(changeCrossrefMatch(root, { ...selection, doi })).rejects.toThrow()
  await expect(changeCrossrefMatch(root, { ...selection, sourceSha256: 'old' })).rejects.toThrow()
  const results = await Promise.allSettled([changeCrossrefMatch(root, selection), changeCrossrefMatch(root, selection)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  await expect(changeMatch(root, { ...manual, entry: second.id })).rejects.toThrow()
  await changeMatch(root, { ...manual, target: '', targetSha256: '' })
  expect((await readTrails(root)).trails.find((t) => t.work.doi === doi)?.entries[0].crossref).toBe(doi)
  await paper('a', 'Replaced\nReferences\n[1] Another entry')
  expect((await resolvedWorks(root)).some((w) => w.doi === doi)).toBe(false)
  await expect(changeCrossrefMatch(root, selection)).rejects.toThrow()
})

it('does not let a new identity for the citing work create a self-reference or block a correction', async () => {
  const text = 'Read [1].\nReferences\n[1] Unknown'
  await paper('a', text)
  const entry = (await readReferenceGraph(root)).references[0]
  const binding = { entry: entry.id, sourceSha256: entry.sourceSha256 }
  await changeCrossrefMatch(root, { ...binding, key: 'selected' })
  await paper('a', text, { doi })
  expect((await readTrails(root)).trails[0].state).toBe('unresolved')
  await expect(changeCrossrefMatch(root, { ...binding, key: 'selected' })).rejects.toThrow()
  await paper('b', 'A different paper')
  await changeMatch(root, { ...binding, target: 'b', targetSha256: manifest.documents.b.sourceSha256 })
  expect((await readTrails(root)).trails[0].entries[0].manual).toBe(true)
})

it('uses a confirmed DOI for local and desktop retrieval and rejects stale requests after undo', async () => {
  await paper('source', 'Study [4].\nReferences\n[4] Vale. Original reference.')
  const entry = (await readReferenceGraph(root)).references[0]
  const binding = { entry: entry.id, sourceSha256: entry.sourceSha256 }
  const { researchPdfHandler } = await import('./research-pdf')
  const { readReviews, changeReview } = await import('./reference-reviews')
  const handle = researchPdfHandler(root)
  const validate = () => handle({ action: 'validate', doi })
  expect((await validate()).status).toBe('error')
  const { workId } = await changeCrossrefMatch(root, { ...binding, key: 'selected' })
  expect(await localReferenceCitation(root, workId)).toMatchObject({ doi })
  expect((await validate()).status).toBe('valid')
  const question = 'field timing'
  const review = (await readReviews(root, question, await resolvedWorks(root))).get(workId)!
  expect(review.state).toBe('unchecked')
  const later = await changeReview(root, { question, workId, revision: review.revision, action: 'later' })
  expect(later.state).toBe('later')
  await changeCrossrefMatch(root, { ...binding, undoDoi: doi })
  expect(await localReferenceCitation(root, workId)).toBeUndefined()
  expect((await validate()).status).toBe('error')
  await expect(changeReview(root, { question, workId, revision: later.revision, action: 'undo' })).rejects.toThrow()
})
