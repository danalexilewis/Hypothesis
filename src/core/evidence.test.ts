import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TextPreviews } from './text-preview'
import { saveSharedMarkdown } from './shared-markdown'
import { buildGraph, loadManifest } from './store'
import { findEvidence, previewEvidence, attachEvidence, inspectEvidence } from './evidence'
import { highlightsForReading, privateHighlights, saveHighlight } from './highlights'
import { listNotes, readNote, saveNote } from './notes'
import { emptyCitations, withEvidence } from './citations'
import type { ManifestDocument } from './types'

vi.mock('./library', () => ({ reindex: vi.fn(async () => ({ ok: true })) }))

const exact = 'We interviewed each pupil seven days after the visit.'
const second = 'We asked them to describe the river without looking at their notes.'
const text = ['---', 'author: M. Chen', 'year: 2025', '---', '', '## Summary', exact, '', '## Methods',
  'Each class visited the river.', '', exact + ' ' + second, ''].join('\r\n')
const passage = { page: 1, start: text.lastIndexOf(exact), exact }
let home: string
let root: string
let doc: ManifestDocument
async function approve(directory: string, raw: string, title: string) {
  const file = path.join(home, 'study.md')
  await writeFile(file, raw)
  const previews = new TextPreviews(directory)
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('Preview failed')
  const result = await previews.approve(preview.token, title)
  if (result.status !== 'approved') throw new Error('Approval failed')
  return (await loadManifest(directory)).documents[result.result.id]
}
beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'evidence-'))
  root = path.join(home, 'first')
  doc = await approve(root, text, 'Chen on rivers')
})
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

it('looks up exact original words and sections and ranks saved results ahead of new matches', async () => {
  await saveHighlight(root, { passage: { ...passage, referenceId: doc.id, sourceSha256: doc.sourceSha256 } })
  const { matches } = await findEvidence(root, 'Chen', { ids: [doc.id], ok: true })
  expect(matches[0]).toMatchObject({ saved: true, location: 'Methods · Paragraph 2', passage })
  expect(matches.filter(m => m.passage?.start === passage.start)).toHaveLength(1)
  expect(matches.some(m => m.passage?.exact.includes('author:'))).toBe(false)
  const next = matches.find(m => m.passage?.exact === second)
  expect(next).toMatchObject({ saved: false, passage: { start: text.indexOf(second) } })
  const { source } = await previewEvidence(root, doc.id, doc.sourceSha256, next!.passage)
  expect(source.pages[0].text).toBe(text)
  expect(source.work).toMatchObject({ author: 'M. Chen', year: '2025' })
  expect(await privateHighlights(root)).toHaveLength(1)
  expect(await listNotes(root)).toHaveLength(0)
})

it('still searches saved words when the local index cannot answer', async () => {
  await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  const found = await findEvidence(root, 'interviewed', { ids: [], ok: false })
  expect(found.incomplete).toBe(true)
  expect(found.matches[0]).toMatchObject({ saved: true, passage })
  expect(await findEvidence(root, 'nothing here', { ids: [], ok: true })).toEqual({ matches: [], incomplete: false, more: false })
})

it('checks the source before attaching, creates one independent highlight and preserves an annotation', async () => {
  const whole = await attachEvidence(root, doc.id, doc.sourceSha256)
  expect(whole.target.range).toBeUndefined()
  expect(await privateHighlights(root)).toHaveLength(0)
  await expect(attachEvidence(root, doc.id, doc.sourceSha256, { ...passage, start: passage.start + 1 })).rejects.toThrow(/verified/)
  await expect(attachEvidence(root, doc.id, 'b'.repeat(64), passage)).rejects.toThrow(/changed/)
  const chosen = await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  expect(chosen.target.range).not.toHaveProperty('page')
  const saved = { ...passage, referenceId: doc.id, sourceSha256: doc.sourceSha256 }
  await saveHighlight(root, { passage: saved, edit: { previous: '', annotation: 'Private' } })
  await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  expect(await privateHighlights(root)).toEqual([{ ...saved, annotation: 'Private' }])
  expect(await listNotes(root)).toEqual([])
  expect((await inspectEvidence(root, chosen.work, chosen.target)).passage).toEqual(passage)
  await saveHighlight(root, { passage: saved, edit: { previous: 'Private', annotation: null } })
  expect((await inspectEvidence(root, chosen.work, chosen.target)).passage).toEqual(passage)
})

it('resolves a renamed identical source offline and refuses changes, invalid ranges and absent sources', async () => {
  const { work, target } = await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  const other = path.join(home, 'second')
  await expect(inspectEvidence(other, work, target)).rejects.toThrow(/no matching copy/)
  await approve(other, text + 'Changed', doc.title)
  await expect(inspectEvidence(other, work, target)).rejects.toThrow(/changed/)
  const copy = await approve(other, text, 'Different title')
  expect((await inspectEvidence(other, work, target)).passage).toEqual(passage)
  expect(await privateHighlights(other)).toEqual([])
  for (const changes of [{ length: 99999 }, { page: 100 }, { start: 0 }, { sha256: 'b'.repeat(64) }])
    await expect(inspectEvidence(other, work, { ...target, range: { ...target.range!, ...changes } })).rejects.toThrow(/verified/)
  const raw = await readFile(copy.markdownPath, 'utf8')
  await writeFile(copy.markdownPath, raw + 'Replacement')
  await expect(inspectEvidence(other, work, target)).rejects.toThrow(/changed/)
  await writeFile(copy.markdownPath, raw)
  await writeFile(copy.sourcePath!, 'Replacement')
  await expect(inspectEvidence(other, work, target)).rejects.toThrow(/changed/)
  await expect(attachEvidence(other, copy.id, copy.sourceSha256)).rejects.toThrow(/changed/)
  await expect(attachEvidence(other, copy.id, copy.sourceSha256, passage)).rejects.toThrow(/changed/)
  expect(await privateHighlights(other)).toEqual([])
})

it('protects a saved annotation if a source changes outside the selected words and allows a safe retry', async () => {
  const source = { ...passage, referenceId: doc.id, sourceSha256: doc.sourceSha256 }
  await saveHighlight(root, { passage: source, edit: { previous: '', annotation: 'First observation.' } })
  const change = { passage: source, edit: { previous: 'First observation.', annotation: 'Revised observation.' } }
  const original = await readFile(doc.markdownPath, 'utf8')
  await writeFile(doc.markdownPath, original + '\nAnother paragraph.')
  await expect(saveHighlight(root, change)).rejects.toThrow(/changed/)
  expect((await privateHighlights(root))[0].annotation).toBe('First observation.')
  await writeFile(doc.markdownPath, original)
  await saveHighlight(root, change)
  expect(await privateHighlights(root)).toEqual([{ ...source, annotation: 'Revised observation.' }])
})

it('keeps reading and searching possible without overwriting damaged private data', async () => {
  const file = path.join(root, 'library/highlights.json')
  await writeFile(file, '{ damaged')
  expect(await highlightsForReading(root)).toMatchObject({ entries: [], problem: expect.stringMatching(/could not read/i) })
  const matches = await findEvidence(root, 'Chen', { ids: [doc.id], ok: true })
  expect(matches.highlightProblem).toMatch(/private highlights/)
  expect(matches.matches.some(m => m.passage?.exact === second)).toBe(true)
  await expect(attachEvidence(root, doc.id, doc.sourceSha256, passage)).rejects.toThrow(/private highlights/)
  expect(await readFile(file, 'utf8')).toEqual('{ damaged')
})

it('reuses one private passage in two drafts and removes only the unused citation and graph connection', async () => {
  const first = await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  const other = await attachEvidence(root, doc.id, doc.sourceSha256, passage)
  const a = await saveNote(root, { title: 'Field study', body: 'Claim [1](#hyp-cite-' + first.target.id + ').',
    citations: withEvidence({ ...emptyCitations(), style: 'numbered' }, first) })
  const b = await saveNote(root, { title: 'Second draft', body: 'Timing [second](#hyp-cite-' + other.target.id + ').',
    citations: withEvidence(emptyCitations(), other) })
  expect((await buildGraph(root)).edges.filter(edge => edge.kind === 'citation')).toHaveLength(2)
  const before = (await readNote(root, b.id))!
  await saveNote(root, { title: a.title, body: 'Claim.', edit: (await readNote(root, a.id))! })
  expect((await readNote(root, a.id))?.citations?.works).toEqual([])
  expect((await buildGraph(root)).edges.filter(edge => edge.kind === 'citation')).toEqual([
    { from: 'note:' + b.id, to: doc.id, kind: 'citation', origin: 'manual' },
  ])
  expect(await readNote(root, b.id)).toEqual(before)
  expect(before.body).toContain('(Chen, 2025)')
  expect((await inspectEvidence(root, other.work, other.target)).passage).toEqual(passage)
  expect(await privateHighlights(root)).toHaveLength(1)
})

it('preserves a real page location and never treats a peer’s claim about the original file as proof', async () => {
  const header = { hypothesis: 1, kind: 'paper', title: 'A shared copy', sourceSha256: doc.sourceSha256 }
  const bytes = Buffer.from('---\n' + JSON.stringify(header) + '\n---\n\n## Page 1\n\n' + exact + '\n\n## Page 2\n\n' + exact)
  const shared = await saveSharedMarkdown(root, bytes)
  const stored = (await loadManifest(root)).documents[shared.id]
  const selected = { page: 2, start: 0, exact }
  const { work, target } = await attachEvidence(root, stored.id, stored.sourceSha256, selected)
  expect(work.sourceSha256).not.toBe(doc.sourceSha256)
  expect(work.unverified).toBe(true)
  expect(target.range?.page).toBe(2)
  const review = await inspectEvidence(root, work, target)
  expect(review.source.work.unverified).toBe(true)
  expect(review.passage).toEqual(selected)
  await expect(inspectEvidence(root, work, { ...target, range: { ...target.range!, page: undefined } })).rejects.toThrow(/verified/)
  expect(await readFile(stored.markdownPath, 'utf8')).toContain('## Page 2\n\n' + exact)
})
