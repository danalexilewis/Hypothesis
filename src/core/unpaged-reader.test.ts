import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { matchPassage, studyPages } from '../../components/passages'
import { pageText } from './document'
import { parseFrontmatter } from './frontmatter'
import { readNote, saveNote } from './notes'
import { referencesDir, sha256, writeJson } from './paths'
import { SHARED_SOURCE_LEAD } from './source-text'

let root = ''
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }) })

it('reads and quotes the exact source text without interpreting Markdown headings as pages', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hypothesis-unpaged-'))
  const raw = '---\r\ntitle: Original document\r\n---\r\n\r\n## Page 10\r\n\r\nExact research passage here.  \r\n'
  const id = 'local-text-source', hash = sha256(raw)
  const file = path.join(referencesDir(root), id + '.md')
  const front = JSON.stringify({ kind: 'reference', id, title: 'Research text', conversion: { method: 'local-text' } })
  const wrapped = `---\n${front}\n---\n\n${raw}`
  await mkdir(referencesDir(root), { recursive: true })
  await writeFile(file, wrapped)
  await writeJson(path.join(root, 'library/manifest.json'), { version: 1, documents: { [id]: { id, title: 'Research text', pdfPath: '', sourceSha256: hash, markdownPath: file, version: 1, method: 'local-text', updatedAt: '2026-12-29' } } })
  const body = parseFrontmatter(wrapped)!.body
  expect(studyPages(body, 'local-text')).toEqual([{ number: 1, text: raw }])
  expect(pageText(body, 1, 'local-text')).toBe(raw)
  expect(pageText(body, 10, 'local-text')).toBeNull()
  expect(matchPassage(body, 'research passage', null, 'local-text')).toMatchObject({ page: null, snippet: expect.stringContaining('Exact research passage here.') })
  const exact = 'research passage'
  const highlight = { referenceId: id, page: 1, sourceSha256: hash, start: raw.indexOf(exact), exact }
  const saved = await saveNote(root, { title: '', body: '', highlight })
  expect(await readNote(root, saved.id)).toMatchObject({ title: 'Research text · Passage', highlights: [expect.objectContaining(highlight)] })
  await expect(saveNote(root, { title: 'Wrong quote', body: '', highlight: { ...highlight, exact: 'different words' } })).rejects.toThrow(/do not match/)
})

it('removes only the peer provenance wrapper around unpaged text', () => {
  const text = '\n# A source heading\n\nVerbatim line.  \n'
  const body = '\n' + SHARED_SOURCE_LEAD + text
  expect(studyPages(body, 'shared-text')).toEqual([{ number: 1, text }])
  expect(pageText(body, 1, 'shared-text')).toBe(text)
})
