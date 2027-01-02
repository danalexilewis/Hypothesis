import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createMarkdownCopy, readMarkdownCopy } from './markdown-copy'
import { TextPreviews } from './text-preview'
import { parseFrontmatter } from './frontmatter'
import { loadManifest } from './store'
import { sha256 } from './paths'
import { privateHighlights } from './highlights'
import { reindex } from './library'

vi.mock('./library', () => ({ reindex: vi.fn(async () => ({ ok: true })) }))
let home: string
afterEach(async () => {
  vi.clearAllMocks()
  if (home) await rm(home, { recursive: true, force: true })
})

const exact = 'The same interview happened seven days later.'
const sourceSha256 = sha256(exact)
const work = { sourceSha256, title: 'What pupils remember', author: 'M. Chen', year: '2025' }
const sample = {
  title: 'Timing matters',
  body: 'The interview [(Chen, 2025)](#hyp-cite-words).\n\nThe study [(Chen, 2025)](#hyp-cite-all).',
  citations: {
    version: 1, style: 'author-year',
    works: [work],
    targets: [
      { id: 'words', sourceSha256, range: { start: 0, length: exact.length, page: 1, sha256: sha256(exact) } },
      { id: 'all', sourceSha256 },
    ],
  },
}

it('exports only cited fields, visible draft text and one readable reference, with no extra copy of the quotation', () => {
  const draft = {
    ...sample, id: 'private-entry', highlights: [{ exact }], history: ['Reading log'],
    citations: {
      ...sample.citations, works: [{ ...work, annotation: 'Private thoughts', unavailable: true, review: { state: 'checked', questionId: 'private-question' } },
        { title: 'Unrelated work', sourceSha256: sha256('another') }],
      targets: sample.citations.targets.map(t => ({ ...t, privateNote: 'Private thoughts', exact })),
    },
  }
  const copy = createMarkdownCopy(draft)
  expect(copy).not.toMatch(/private|Reading log|Unrelated work|unavailable|questionId|checked/i)
  expect(copy).not.toContain(exact)
  expect(copy).toContain('## References\n\nM. Chen (2025). What pupils remember')
  expect(parseFrontmatter(copy)?.data).toEqual({
    hypothesisDraft: 1, title: sample.title, hypothesisCitations: sample.citations,
  })
  for (const raw of [copy, '\uFEFF' + copy.replaceAll('\n', '\r\n'),
    copy.replace('hypothesisDraft: 1\ntitle: Timing matters', 'title: Timing matters\nhypothesisDraft: 1')])
    expect(readMarkdownCopy(raw)).toEqual({ ...sample, problem: false })
})

it('retains written words and web links while removing notebook links, hidden HTML and attachment destinations', () => {
  const draft = {
    ...sample, body: sample.body + [
      '', '[A deliberate point](/notes/secret-diary#quote-3) and [another](/references/hidden-id).',
      '[Context][memo] and [a public article](https://example.org/article "Private tooltip").',
      '![Diagram](file:///Users/private/chart.png) and [a local file](../../private-file.pdf).',
      '[Study](http://127.0.0.1:3000/hypothesis/notes/private) <!-- private reminder -->',
      '[memo]: /notes/secret-diary',
    ].join('\n\n'),
  }
  const copy = createMarkdownCopy(draft)
  expect(copy).toContain('A deliberate point and another.')
  expect(copy).toContain('Context and [a public article](<https://example.org/article>).')
  expect(copy).toContain('Diagram and a local file.')
  expect(copy).not.toMatch(/private|secret-diary|hidden-id|127\.0\.0|\/notes\/|\/Users\//i)
  expect(() => createMarkdownCopy({ ...sample, body: 'See file:///Users/example/field-notes' })).toThrow(/local path/)
  expect(() => createMarkdownCopy({ ...sample, body: 'clinic&#32;letter' })).toThrow(/import checks/)
})

it('keeps provenance visible and fails safely on damaged destinations or unfamiliar draft formats', () => {
  const copy = createMarkdownCopy({ ...sample, citations: { ...sample.citations, works: [{ ...work, unverified: true }] } })
  expect(copy).toContain('Check the original source')
  expect(readMarkdownCopy(copy)?.citations?.works[0].unverified).toBe(true)
  for (const invalid of [copy.replace('#hyp-cite-all', '#hyp-cite-lost'), copy.replace('version: 1', 'version: 2'),
    copy.replace('id: words', 'id: all'), copy.replace('start: 0', 'start: -4')]) {
    const draft = readMarkdownCopy(invalid)
    expect(draft?.problem).toBe(true)
    expect(draft?.body).toContain('M. Chen (2025). What pupils remember')
  }
  expect(() => createMarkdownCopy({ ...sample, body: '[Missing](#hyp-cite-orphan)' })).toThrow(/unresolved/)
  expect(readMarkdownCopy('---\ntitle: Some other draft\n---\n\n# Header')).toBeNull()
  expect(readMarkdownCopy('---\nhypothesisDraft: 1\nbroken: [\n---\n\nDraft')?.problem).toBe(true)
})

it('requires a fresh local approval after edits, rejects unsafe copies without storage or indexing and retains original bytes', async () => {
  home = await mkdtemp(path.join(tmpdir(), 'library-copy-'))
  const file = path.join(home, 'draft.md')
  const root = path.join(home, 'other')
  const copy = createMarkdownCopy(sample)
  const previews = new TextPreviews(root)
  await writeFile(file, copy)
  const initial = await previews.preview(file)
  if (initial.status !== 'ready') throw new Error('Preview failed')
  await writeFile(file, copy + 'Clinic%20letter%20MRN%20ABC123')
  expect(await previews.approve(initial.token, sample.title)).toMatchObject({ status: 'changed' })
  expect(await previews.preview(file)).toMatchObject({ status: 'refused' })
  expect(reindex).not.toHaveBeenCalled()
  await expect(stat(root)).rejects.toMatchObject({ code: 'ENOENT' })
  await writeFile(file, copy)
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('Preview failed')
  const approved = await previews.approve(preview.token, sample.title)
  if (approved.status !== 'approved') throw new Error('Approval failed')
  const doc = (await loadManifest(root)).documents[approved.result.id]
  expect(await readFile(doc.sourcePath!, 'utf8')).toBe(copy)
  expect(parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))?.body).toBe('\n' + copy)
  expect(reindex).toHaveBeenCalledOnce()
  expect(await privateHighlights(root)).toEqual([])
})
