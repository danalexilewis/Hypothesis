import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { studyDocument, pageText } from './document'
import { parseFrontmatter } from './frontmatter'
import { readNote, saveNote } from './notes'
import { notesDir, referencesDir, sha256, writeJson } from './paths'
import { prepareSharedMarkdown, saveSharedMarkdown, screenSharedMarkdown } from './shared-markdown'
import { unpagedSourceText } from './source-text'
import { loadManifest } from './store'

vi.mock('./library', () => ({ reindex: vi.fn(async () => ({ ok: true })) }))
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function root() { const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-network-')); roots.push(dir); return dir }
const network = (header: object, body: string) => Buffer.from(`---\n${JSON.stringify({ hypothesis: 1, ...header })}\n---\n\n${body}`)

describe('screened Markdown network documents', () => {
  it('shares only the selected note body, then saves an approved snapshot without overwriting notes', async () => {
    const from = await root(), to = await root()
    const local = await saveNote(from, { title: 'Shared methods', body: 'A selected synthetic observation.' })
    await appendFile(path.join(notesDir(from), `${local.id}.md`), '  \n  ')
    await saveNote(from, { title: 'Other', body: 'Unrelated private text.' })
    await saveNote(to, { title: 'Shared methods', body: 'An existing local note.' })
    const selected = await prepareSharedMarkdown(from, 'note', local.id)
    expect(selected.name).toBe('note.md')
    expect(selected.bytes.toString()).not.toContain('Unrelated private text')
    const wire = screenSharedMarkdown(selected.bytes)
    expect(wire).toMatchObject({ kind: 'note', title: 'Shared methods', body: '\nA selected synthetic observation.\n  \n  ' })
    const saved = await saveSharedMarkdown(to, selected.bytes)
    expect(saved).toMatchObject({ kind: 'note', decision: 'added', indexUpdated: true })
    expect(await readNote(to, saved.id)).toMatchObject({ title: 'Shared methods', body: 'A selected synthetic observation.' })
    expect(parseFrontmatter(await readFile(path.join(notesDir(to), `${saved.id}.md`), 'utf8'))?.body).toBe(wire.body)
    expect((await prepareSharedMarkdown(to, 'note', saved.id)).bytes).toEqual(selected.bytes)
    expect(await readNote(to, 'shared-methods')).toMatchObject({ body: 'An existing local note.' })
    expect(await saveSharedMarkdown(to, selected.bytes)).toMatchObject({ id: saved.id, decision: 'unchanged' })
  })

  it('preserves all received paper whitespace when saving and re-sharing', async () => {
    const to = await root()
    const body = '## Page 1\n\nA line with a Markdown hard break.  \nThe next line.\n\n   '
    const bytes = network({ kind: 'paper', title: 'Whitespace study', sourceSha256: 'a'.repeat(64) }, body)
    const saved = await saveSharedMarkdown(to, bytes)
    const doc = (await loadManifest(to)).documents[saved.id]
    const stored = parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))!
    expect(stored.body.slice(stored.body.indexOf('## Page 1'))).toBe(body)
    expect((await prepareSharedMarkdown(to, 'paper', saved.id)).bytes).toEqual(bytes)
    expect(await saveSharedMarkdown(to, bytes)).toMatchObject({ decision: 'unchanged' })
  })

  it('shares extracted page text and citation without a PDF, and marks it as unverified on receipt', async () => {
    const from = await root(), to = await root()
    const sourceSha = 'b'.repeat(64)
    const text = 'A precise page passage with original punctuation, preserved exactly.'
    const built = studyDocument({ id: 'topic/paper', title: 'Synthetic study', pdfPath: '/private/selected.pdf', fileName: 'selected.pdf', sourceSha, bytes: 200, pages: [{ number: 1, text }], method: 'poppler', poppler: 'test', previous: undefined, approvedCitation: { url: 'https://example.org/paper' }, now: '2026-12-29' })
    const file = path.join(referencesDir(from), 'topic/paper.md')
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, built.markdown)
    await writeJson(path.join(from, 'library/manifest.json'), { version: 1, documents: { 'topic/paper': { id: 'topic/paper', title: 'Synthetic study', pdfPath: '/private/selected.pdf', markdownPath: file, sourceSha256: sourceSha, method: 'poppler', version: 1, updatedAt: '2026-12-29' } } })
    const selected = await prepareSharedMarkdown(from, 'paper', 'topic/paper')
    const wire = screenSharedMarkdown(selected.bytes)
    expect(selected.name).toBe('paper.md')
    expect(wire).toMatchObject({ kind: 'paper', sourceSha256: sourceSha, citation: { url: 'https://example.org/paper' } })
    expect(wire.body).toContain(text)
    expect(selected.bytes.toString()).not.toContain('/private/selected.pdf')
    expect(selected.bytes.toString()).not.toContain('Provenance:')
    const saved = await saveSharedMarkdown(to, selected.bytes)
    const doc = (await loadManifest(to)).documents[saved.id]
    expect(doc).toMatchObject({ method: 'shared-markdown', pdfPath: '', sourceSha256: sha256(selected.bytes) })
    const markdown = parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))!
    expect(markdown.data.reported_source_sha256).toBe(sourceSha)
    expect(markdown.body).toContain('Verify the original source before citing')
    expect(pageText(markdown.body, 1)).toBe(text)
    await expect(readdir(path.join(to, 'Papers'))).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await prepareSharedMarkdown(to, 'paper', saved.id)).bytes).toEqual(selected.bytes)
    expect(await saveSharedMarkdown(to, selected.bytes)).toMatchObject({ id: saved.id, decision: 'unchanged' })
  })

  it('retains an unpaged Markdown source without treating its own page headings as delimiters', async () => {
    const to = await root()
    const body = '---\ntitle: Original source frontmatter\n---\n\n## Page 10\n\nVerbatim text.  \n'
    const bytes = network({ kind: 'paper', title: 'Markdown source', sourceSha256: 'c'.repeat(64), sourceFormat: 'markdown' }, body)
    const saved = await saveSharedMarkdown(to, bytes)
    const doc = (await loadManifest(to)).documents[saved.id]
    expect(doc.method).toBe('shared-text')
    const stored = parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))!
    expect(unpagedSourceText(stored.body, doc.method)).toBe(body)
    expect((await prepareSharedMarkdown(to, 'paper', saved.id)).bytes).toEqual(bytes)
    expect(await saveSharedMarkdown(to, bytes)).toMatchObject({ decision: 'unchanged' })
  })

  it('shares text extracted from a Word source as Markdown, without the original document', async () => {
    const from = await root(), to = await root()
    const id = 'local-word-source', sourceSha = 'd'.repeat(64)
    const body = 'First paragraph.\n\nTable row\tValue\n'
    const file = path.join(referencesDir(from), `${id}.md`)
    const metadata = { id, kind: 'reference', title: 'Word source', sourceFormat: 'docx', conversion: { method: 'local-text' } }
    await mkdir(referencesDir(from), { recursive: true })
    await writeFile(file, `---\n${JSON.stringify(metadata)}\n---\n\n${body}`)
    await writeJson(path.join(from, 'library/manifest.json'), { version: 1, documents: { [id]: { id, title: 'Word source', pdfPath: '', sourcePath: '/private/original.docx', sourceSha256: sourceSha, markdownPath: file, method: 'local-text', version: 1, updatedAt: '2026-12-29' } } })
    const selected = await prepareSharedMarkdown(from, 'paper', id)
    expect(screenSharedMarkdown(selected.bytes)).toMatchObject({ kind: 'paper', sourceFormat: 'docx', sourceSha256: sourceSha, body })
    expect(selected.bytes.toString()).not.toContain('/private/original.docx')
    const saved = await saveSharedMarkdown(to, selected.bytes)
    const document = (await loadManifest(to)).documents[saved.id]
    expect(document.method).toBe('shared-text')
    expect(unpagedSourceText(parseFrontmatter(await readFile(document.markdownPath, 'utf8'))!.body, document.method)).toBe(body)
    expect((await prepareSharedMarkdown(to, 'paper', saved.id)).bytes).toEqual(selected.bytes)
  })

  it('rejects sensitive or invalid content before creating files and respects cancellation', async () => {
    const to = await root()
    for (const bytes of [
      network({ kind: 'paper', title: 'Safe title', sourceSha256: 'a'.repeat(64) }, '## Page 1\nSafe text.\n\n## Page 2\nClinic letter MRN ABC123'),
      network({ kind: 'note', title: 'Safe title' }, 'A password = synthetic-secret-12345'),
      network({ kind: 'note', title: 'Safe title' }, 'Patient &#77;&#82;&#78; ABC123'),
      Buffer.from('---\n{"hypothesis":1,"kind":"note","title":"\\u004d\\u0052\\u004e ABC123"}\n---\n\nSafe body'),
      Buffer.from('%PDF-1.7\nnot Markdown'),
      network({ kind: 'paper', title: 'Safe title', sourceSha256: 'a'.repeat(64) }, 'Missing required page marker.'),
    ]) {
      expect(() => screenSharedMarkdown(bytes)).toThrow()
      await expect(saveSharedMarkdown(to, bytes)).rejects.toThrow()
    }
    await expect(saveSharedMarkdown(to, network({ kind: 'note', title: 'Safe title' }, 'Ordinary synthetic text.'), () => false)).rejects.toThrow(/cancelled/)
    await expect(readdir(path.join(to, 'content'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('does not follow a selected note symlink into an unrelated file', async () => {
    const dir = await root(), outside = await root()
    await mkdir(notesDir(dir), { recursive: true })
    await writeFile(path.join(outside, 'private.txt'), 'A different private file.')
    await symlink(path.join(outside, 'private.txt'), path.join(notesDir(dir), 'link.md'))
    await expect(prepareSharedMarkdown(dir, 'note', 'link')).rejects.toThrow()
  })
})
