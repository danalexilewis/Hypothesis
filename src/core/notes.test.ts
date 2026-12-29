import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { notesDir } from './paths'
import { readNote, saveNote, listNotes } from './notes'
import { buildGraph, saveManifest } from './store'
import { changeTodo, listTodos } from './todos'
import { parseFrontmatter } from './frontmatter'
import { mention, links, pointsTo, visibleText, wordCount } from './links'

describe('note titles and search previews', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'hypothesis-notes-'))
    await mkdir(notesDir(root), { recursive: true })
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('uses the saved title and excludes storage fields from note text', async () => {
    await writeFile(
      path.join(notesDir(root), 'reading-list.md'),
      '---\ntitle: Reading list\nkind: note\nid: reading-list\n---\n\nReview abstracts.\n\nCompare methods.\n',
    )
    expect(await readNote(root, 'reading-list')).toMatchObject({
      id: 'reading-list',
      title: 'Reading list',
      body: 'Review abstracts.\n\nCompare methods.',
    })
  })

  it('allows plain Markdown and ignores missing or out-of-folder results', async () => {
    await writeFile(path.join(notesDir(root), 'ideas.md'), 'One thought.')
    await writeFile(path.join(root, 'content', 'other.md'), 'Outside notes.')
    expect(await readNote(root, 'ideas')).toMatchObject({ id: 'ideas', title: 'ideas', body: 'One thought.' })
    expect(await readNote(root, 'deleted')).toBeNull()
    expect(await readNote(root, '../other')).toBeNull()
  })

  it('lists all readable notes in created order while skipping invalid notes', async () => {
    await Promise.all(Array.from({ length: 40 }, (_, i) => writeFile(
      path.join(notesDir(root), `note-${i}.md`),
      `---\ntitle: Note ${i}\ncreated: 2026-01-${String((i % 28) + 1).padStart(2, '0')}\n---\n\nText.\n`,
    )))
    await writeFile(path.join(notesDir(root), 'invalid.md'), '---\nhighlights: not-a-list\n---\nInvalid.\n')
    const notes = await listNotes(root)
    expect(notes).toHaveLength(40)
    expect(new Set(notes.map(note => note.id)).size).toBe(40)
    expect(notes.map(note => note.created)).toEqual(notes.map(note => note.created).sort().reverse())
  })
})

describe('personal notebook', () => {
  let root: string
  const text = 'First line.\nSecond line.\n\nFirst line.'
  const sourceSha256 = 'a'.repeat(64)
  const highlight = {
    referenceId: 'journal/paper',
    page: 2,
    exact: 'First line.',
    start: text.lastIndexOf('First line.'),
    sourceSha256,
  }
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'notebook-'))
    const markdownPath = path.join(root, 'study.md')
    await writeFile(markdownPath, '---\ntitle: Example\n---\n## Page 2\n\n' + text + '\n')
    await saveManifest(root, {
      version: 1,
      documents: {
        'journal/paper': {
          id: 'journal/paper',
          markdownPath,
          title: 'Example',
          sourceSha256,
          version: 1,
          updatedAt: '',
          method: 'text',
          pdfPath: '',
        },
      },
    })
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('creates, reopens, edits and rejects duplicate or invalid notes without losing content', async () => {
    await expect(saveNote(root, { title: ' ', body: 'Text' })).rejects.toThrow(/title/)
    await expect(saveNote(root, { title: 'Draft', body: ' ' })).rejects.toThrow(/text/)
    const { id } = await saveNote(root, { title: 'Draft', body: 'First version.' })
    await expect(saveNote(root, { title: 'Draft', body: 'Other text.' })).rejects.toThrow(/already exists/)
    const first = (await readNote(root, id))!
    await saveNote(root, { title: 'Revised', body: 'Second version.', edit: { id, revision: first.revision } })
    expect(await readNote(root, id)).toMatchObject({ title: 'Revised', body: 'Second version.' })
    await expect(saveNote(root, { title: 'Stale', body: 'Lost', edit: { id, revision: first.revision } })).rejects.toThrow(/changed on disk/)
    expect((await readNote(root, id))?.body).toBe('Second version.')
  })

  it('preserves the selected occurrence and supports multiple exact quotes in an edited note', async () => {
    const { id } = await saveNote(root, { title: 'Questions', body: 'Compare methods.' })
    const before = (await readNote(root, id))!
    const addTo = { id, revision: before.revision }
    await saveNote(root, { title: '', body: 'Follow up.', highlight, addTo })
    const note = (await readNote(root, id))!
    expect(note.highlights[0]).toMatchObject(highlight)
    expect(note.body).toBe('Compare methods.\n\nFollow up.')
    await expect(saveNote(root, { title: 'Overwrite', body: 'Lost', edit: addTo })).rejects.toThrow(/changed on disk/)
    await saveNote(root, {
      title: '',
      body: '',
      addTo: { id, revision: note.revision },
      highlight: { ...highlight, start: 0, exact: 'First line.\nSecond line.' },
    })
    const again = (await readNote(root, id))!
    expect(again.highlights[1].exact).toBe('First line.\nSecond line.')
    await saveNote(root, { title: 'Updated', body: 'Review the methods.', edit: { id, revision: again.revision } })
    expect((await readNote(root, id))!.highlights).toEqual(again.highlights)
    expect((await buildGraph(root)).edges).toContainEqual({
      from: 'note:' + id,
      to: 'journal/paper',
      kind: 'quote',
      origin: 'quote',
    })
    expect(await readFile(path.join(root, 'study.md'), 'utf8')).toBe(
      '---\ntitle: Example\n---\n## Page 2\n\n' + text + '\n',
    )
  })

  it('records visible word count and links while preserving custom frontmatter', async () => {
    const file = path.join(notesDir(root), 'review.md')
    await mkdir(notesDir(root), { recursive: true })
    await writeFile(file, '---\ntitle: Review\ntags: [methods]\n---\n\nPrevious version.\n')
    const note = (await readNote(root, 'review'))!
    const body = '## My **review**\n\n- Check [@Study design](/references/journal/paper)\n- Compare results'
    await saveNote(root, { title: 'Review', body, edit: { id: note.id, revision: note.revision } })
    const data = parseFrontmatter(await readFile(file, 'utf8'))!.data
    expect(data).toMatchObject({
      title: 'Review',
      wordCount: 7,
      linkedItems: ['/references/journal/paper'],
      tags: ['methods'],
    })
    expect(visibleText(body)).toBe('My review\nCheck @Study design\nCompare results')
    expect(wordCount('')).toBe(0)
  })

  it('refuses mismatched page, words, position and source', async () => {
    for (const patch of [{ page: 1 }, { exact: 'first line.' }, { start: 1 }, { sourceSha256: 'b'.repeat(64) }]) {
      await expect(saveNote(root, { title: '', body: '', highlight: { ...highlight, ...patch } })).rejects.toThrow(
        /do not match/,
      )
    }
    expect(await listNotes(root)).toEqual([])
  })

  it('links notes to nested papers, but ignores examples in code blocks', async () => {
    const url = '/references/journal/paper'
    const body = mention({ kind: 'Paper', href: url, title: '[Review] of methods' }) + '\n\n`[@else](/notes/else)`'
    const saved = await saveNote(root, { title: 'Methods', body })
    expect([...links(body)]).toEqual([url])
    expect((await buildGraph(root)).edges).toContainEqual({
      from: 'note:' + saved.id,
      to: 'journal/paper',
      kind: 'mention',
      origin: 'manual',
    })
  })

  it('keeps linked to-dos in Markdown and supports completing and reopening them', async () => {
    const body = 'Review [@Methods](/notes/methods#quote-0)'
    const { id } = await changeTodo(root, { body })
    for (const done of [true, false]) {
      await changeTodo(root, { id, done })
      expect(await listTodos(root)).toEqual([{ id, body, done }])
    }
    expect(pointsTo(links(body), '/notes/methods')).toBe(true)
    expect(pointsTo(links(body), '/notes/method')).toBe(false)
    await expect(changeTodo(root, { id: '../notes/methods', done: true })).rejects.toThrow()
  })
})
