import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { StarterKit } from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { citationLabel, citationLinks, emptyCitations, formatCitations, withReferences, withoutReferences } from './citations'
import { citationsSchema, type Citations } from './citation-types'
import { saveNote, readNote } from './notes'
import { notesDir, sha256 } from './paths'

const study = { sourceSha256: sha256('a'), title: 'What pupils remember', author: 'M. Chen', year: '2025' }
const other = { sourceSha256: sha256('b'), title: 'Field journals' }
const citations: Citations = {
  ...emptyCitations(), works: [study, other],
  targets: [
    { id: 'whole', sourceSha256: study.sourceSha256 },
    { id: 'method', sourceSha256: study.sourceSha256, range: { page: 1, start: 28, length: 4, sha256: sha256('word') } },
    { id: 'journal', sourceSha256: other.sourceSha256 },
  ],
}
const timing = 'The interviews [(Chen, 2025)](#hyp-cite-method).'
const whole = 'One study [(Chen, 2025)](#hyp-cite-whole).'
const journal = 'A journal [(Field journals, n.d.)](#hyp-cite-journal).'
const content = [timing, journal, whole].join('\n\n')
let root: string
afterEach(async () => { if (root) await rm(root, { force: true, recursive: true }) })

it('keeps Tiptap destinations through two saves for both styles and reorders the reference list by first use', () => {
  for (const style of ['author-year', 'numbered'] as const) {
    const reordered = [journal, whole, timing].join('\n\n')
    const expected = formatCitations(reordered, { ...citations, style })
    expect(expected.citations.works).toEqual([other, study])
    if (style === 'numbered') expect([...expected.labels.values()]).toEqual(['[1]', '[2]', '[2]'])
    else expect([...expected.labels.values()]).toEqual(['(Field journals, n.d.)', '(Chen, 2025)', '(Chen, 2025)'])
    let markdown = expected.body
    for (let i = 0; i < 2; i++) {
      const editor = new Editor({
        element: null,
        extensions: [StarterKit.configure({ link: { openOnClick: false, autolink: false }, trailingNode: false }), Markdown],
        contentType: 'markdown', content: markdown,
      })
      markdown = editor.getMarkdown()
      expect(citationLinks(markdown).map(link => link.id)).toEqual(['journal', 'whole', 'method'])
      expect(formatCitations(markdown, citations).body).toBe(reordered)
      editor.destroy()
    }
  }
})

it('removes only unused entries, ignores code and ordinary links, and never guesses at orphan destinations', () => {
  const plain = '(Chen, 2025) [Manual](#section) ' + String.fromCharCode(96) + whole + String.fromCharCode(96)
  const broken = '[Unresolved](#hyp-cite-lost)'
  const result = formatCitations([plain, timing, broken].join('\n\n'), citations)
  expect(result.body).toEqual([plain, timing, broken].join('\n\n'))
  expect(result.citations.targets.map(t => t.id)).toEqual(['method'])
  expect(result.citations.works).toEqual([study])
  expect(result.missing).toEqual(['lost'])
  expect(formatCitations(plain, citations).citations.works).toEqual([])
  expect(citationsSchema.safeParse({ ...citations, targets: [citations.targets[0], citations.targets[0]] }).success).toBe(false)
  expect(citationLabel({ ...other, author: 'Chen, M.' }, 'author-year', 1)).toBe('(Chen, n.d.)')
})

it('saves the readable reference list and preserves edits, custom fields and identity when a writer reorders Markdown externally', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'citation-'))
  const saved = await saveNote(root, { title: 'Literature review', body: content, citations })
  const file = path.join(notesDir(root), saved.id + '.md')
  const before = (await readNote(root, saved.id))!
  const raw = await readFile(file, 'utf8')
  expect(raw).toContain('## References')
  expect(raw).toContain('M. Chen (2025). What pupils remember')
  expect(before.body).toBe(content)
  const moved = [journal, whole, timing].join('\n\n')
  const changed = raw.replace(content, moved).replace('kind: note', 'kind: note\ntags: [fieldwork]')
  await writeFile(file, '\uFEFF' + changed.replaceAll('\n', '\r\n'))
  const now = (await readNote(root, saved.id))!
  expect(now.citations?.works).toEqual([other, study])
  expect(now.body).toEqual(moved)
  expect(now.body).not.toContain('hypothesisCitations')
  await expect(saveNote(root, { title: 'Title', body: 'New', edit: before })).rejects.toThrow(/changed/)
  await saveNote(root, { title: now.title, body: moved, edit: now, citations: { ...now.citations!, style: 'numbered' } })
  const numbered = (await readNote(root, saved.id))!
  expect(numbered.citations!.style).toBe('numbered')
  expect(citationLinks(numbered.body).map(l => l.id)).toEqual(['journal', 'whole', 'method'])
  expect(await readFile(file, 'utf8')).toContain('fieldwork')
  const markdown = withReferences('## References\n\nManual notes.', citations)
  expect(withoutReferences(markdown)).toBe('## References\n\nManual notes.')
})

it('keeps a draft readable and flags a broken citation instead of failing to open the note', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'citation-'))
  const saved = await saveNote(root, { title: 'Other draft', body: timing, citations })
  const file = path.join(notesDir(root), saved.id + '.md')
  const raw = await readFile(file, 'utf8')
  await writeFile(file, raw.replace('#hyp-cite-method', '#hyp-cite-unknown'))
  expect(await readNote(root, saved.id)).toMatchObject({ citationProblem: true, body: timing.replace('method', 'unknown') })
  await writeFile(file, raw.replace('version: 1', 'version: 7'))
  expect(await readNote(root, saved.id)).toMatchObject({ citationProblem: true, body: expect.stringContaining(timing) })
})
