import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { privateHighlights, readingHighlights, saveHighlight } from './highlights'
import { listNotes, readNote, saveNote } from './notes'
import { notesDir, referencesDir, sha256 } from './paths'
import { fingerprintContent, saveManifest } from './store'
import { passageLocation, textBlocks } from './reading'

const exact = 'We interviewed each pupil seven days after the visit.'
const text = ['## Summary', exact, '', '## Page 10', 'The visit was in June 🏞️.', '', exact, 'We asked about the river.', '', '## Page 10', exact].join('\r\n')
const pages = [{ number: 1, text }]
const sourceSha256 = sha256(text)
const referenceId = 'river'
const passage = { referenceId, page: 1, start: text.indexOf(exact, text.indexOf('June')), exact, sourceSha256 }
let root: string, file: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reading-'))
  await mkdir(referencesDir(root), { recursive: true })
  file = path.join(referencesDir(root), 'river.md')
  await writeFile(file, '---\ntitle: River\n---\n\n' + text)
  await saveManifest(root, { version: 1, documents: { river: {
    id: referenceId, title: 'River', method: 'local-text', version: 1, sourceSha256, markdownPath: file, pdfPath: '', updatedAt: '',
  } } })
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('keeps exact offsets for repeated headings, Unicode and Windows line breaks', () => {
  const blocks = textBlocks(pages[0], true)
  for (const block of blocks) expect(text.slice(block.start, block.start + block.text.length)).toBe(block.text)
  expect(passageLocation(blocks, passage.start)).toBe('Page 10 · Paragraph 2')
  expect(passageLocation(blocks, text.lastIndexOf(exact))).toBe('Page 10 (2) · Paragraph 1')
  expect(textBlocks({ number: 5, text }, false).every(block => block.location === 'Page 5')).toBe(true)
})

it('saves privately, safely retries, protects concurrent edits and leaves the source and index untouched', async () => {
  const before = await fingerprintContent(root)
  const source = await readFile(file)
  await saveHighlight(root, { passage })
  const edit = { previous: '', annotation: 'Compare dates.' }
  await saveHighlight(root, { passage, edit })
  await saveHighlight(root, { passage, edit })
  await saveHighlight(root, { passage })
  await expect(saveHighlight(root, { passage, edit: { previous: '', annotation: 'A stale change.' } })).rejects.toThrow(/changed elsewhere/)
  expect(await privateHighlights(root)).toEqual([{ ...passage, annotation: edit.annotation }])
  expect(await listNotes(root)).toEqual([])
  expect(await readFile(file)).toEqual(source)
  expect(await fingerprintContent(root)).toBe(before)
  await saveHighlight(root, { passage, edit: { previous: edit.annotation, annotation: null } })
  expect(await privateHighlights(root)).toEqual([])
})

it('combines two linked quotes, keeping original indexes and distinct occurrences and overlaps', async () => {
  const first = { ...passage, start: text.indexOf(exact) }
  const a = await saveNote(root, { title: 'A', body: 'Separate thoughts.', highlight: first })
  await saveNote(root, { title: '', body: '', highlight: passage, addTo: { id: a.id, revision: (await readNote(root, a.id))!.revision } })
  const b = await saveNote(root, { title: 'B', body: '', highlight: passage })
  const notePath = path.join(notesDir(root), a.id + '.md')
  const before = await readFile(notePath)
  await saveHighlight(root, { passage, edit: { previous: '', annotation: 'Timing' } })
  await saveHighlight(root, { passage: { ...passage, exact: 'We interviewed' } })
  const notes = await listNotes(root)
  const entries = await privateHighlights(root)
  const { highlights } = readingHighlights(referenceId, sourceSha256, pages, entries, notes)
  expect(highlights.map(h => h.start)).toEqual([first.start, passage.start, passage.start])
  expect(highlights[2].notes.map(n => n.href).sort()).toEqual(['/notes/' + a.id + '#quote-1', '/notes/' + b.id + '#quote-0'].sort())
  expect(highlights[2].annotation).toBe('Timing')
  expect(readingHighlights(referenceId, 'b'.repeat(64), pages, entries, notes).highlights).toHaveLength(0)
  expect(await readFile(notePath)).toEqual(before)
})

it('refuses mismatches and unsafe annotations without saving them', async () => {
  for (const patch of [{ start: 0 }, { exact: 'Other words.' }, { page: 2 }, { sourceSha256: 'a'.repeat(64) }]) {
    await expect(saveHighlight(root, { passage: { ...passage, ...patch } })).rejects.toThrow(/changed/)
  }
  await expect(saveHighlight(root, { passage, edit: { previous: '', annotation: 'Clinic letter' } })).rejects.toThrow(/private data/)
  expect(await privateHighlights(root)).toEqual([])
})
