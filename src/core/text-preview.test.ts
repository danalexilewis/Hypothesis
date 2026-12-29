import { mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { TextPreviews, MAX_TEXT_BYTES } from './text-preview'
import { parseFrontmatter } from './frontmatter'
import { loadManifest } from './store'
import { withLibraryMutation } from './library-mutation'

const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))) })
async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-text-')); dirs.push(dir)
  return { dir, root: path.join(dir, 'library-root'), file: path.join(dir, 'research.md'), previews: new TextPreviews(path.join(dir, 'library-root')) }
}
async function absent(file: string) { expect(await stat(file).catch(() => null)).toBeNull() }

it('preserves exact Markdown including its own frontmatter and whitespace, and deduplicates', async () => {
  const { root, file, previews } = await setup()
  const text = '---\r\ntitle: Source\r\n---\r\n\r\n## Page 2\r\nResearch text.  \r\n\r\n'
  await writeFile(file, text)
  const preview = await previews.preview(file)
  expect(preview).toMatchObject({ status: 'ready', body: text, format: 'markdown', size: Buffer.byteLength(text) })
  if (preview.status !== 'ready') throw new Error('preview failed')
  await absent(root)
  const result = await previews.approve(preview.token, 'Approved title')
  expect(result).toMatchObject({ status: 'approved', result: { decision: 'added', title: 'Approved title' } })
  if (result.status !== 'approved') throw new Error('approval failed')
  const document = (await loadManifest(root)).documents[result.result.id]
  expect(document).toMatchObject({ method: 'local-text', pdfPath: '', sourceFormat: 'markdown' })
  expect(await readFile(document.sourcePath!)).toEqual(Buffer.from(text))
  const reference = await readFile(document.markdownPath, 'utf8')
  const parsed = parseFrontmatter(reference)!
  expect(parsed.data.sourceFormat).toBe('markdown')
  expect(parsed.body).toBe('\n' + text)
  const again = await previews.preview(file)
  if (again.status !== 'ready') throw new Error('preview failed')
  expect(await previews.approve(again.token, 'Different title')).toMatchObject({ status: 'approved', result: { decision: 'unchanged', title: 'Approved title' } })
})

it('supports plain text and refuses a changed source', async () => {
  const { root, dir, previews } = await setup()
  const file = path.join(dir, 'article.txt')
  await writeFile(file, 'First text.\n')
  const preview = await previews.preview(file)
  expect(preview).toMatchObject({ status: 'ready', format: 'text' })
  if (preview.status !== 'ready') throw new Error('preview failed')
  await writeFile(file, 'Different text.\n')
  expect(await previews.approve(preview.token, 'Article')).toMatchObject({ status: 'changed' })
  await absent(root)
})

it('refuses clinical data and sensitive titles before storage', async () => {
  const { root, dir, file, previews } = await setup()
  for (const content of ['Clinic letter MRN ABC123', 'Clinic%20letter%20MRN%20ABC123', 'clinic&#32;letter', 'clinic&amp;#32;letter']) {
    await writeFile(file, content)
    expect(await previews.preview(file)).toMatchObject({ status: 'refused' })
  }
  const named = path.join(dir, 'Clinic letter MRN ABC123.txt')
  await writeFile(named, 'A safe research document.')
  expect(await previews.preview(named)).toMatchObject({ status: 'refused' })
  await writeFile(file, 'A safe research document.')
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('preview failed')
  expect(await previews.approve(preview.token, 'Clinic letter MRN ABC123')).toMatchObject({ status: 'refused' })
  await absent(root)
})

it('rejects invalid UTF-8, binary, empty and oversized input without saving', async () => {
  const { root, file, previews } = await setup()
  for (const bytes of [Buffer.from([0xff, 0xfe]), Buffer.from('binary\0text'), Buffer.from(' \n'), Buffer.alloc(MAX_TEXT_BYTES + 1, 65)]) {
    await writeFile(file, bytes)
    expect((await previews.preview(file)).status).not.toBe('ready')
  }
  await absent(root)
})

it('cancels an approval capability without writing', async () => {
  const { root, file, previews } = await setup()
  await writeFile(file, 'A local research observation.')
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('preview failed')
  previews.cancel(preview.token)
  expect(await previews.approve(preview.token, 'Observation')).toMatchObject({ status: 'expired' })
  await absent(root)
})

it('cancellation while waiting for the library lock prevents source and reference writes', async () => {
  const { root, file, previews } = await setup()
  await writeFile(file, 'A local research observation.')
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('preview failed')
  let release!: () => void
  let locked!: () => void
  const acquired = new Promise<void>(resolve => { locked = resolve })
  const unblock = new Promise<void>(resolve => { release = resolve })
  const hold = withLibraryMutation(root, async () => { locked(); await unblock })
  await acquired
  const approval = previews.approve(preview.token, 'Observation')
  previews.cancel(preview.token)
  release()
  await hold
  expect(await approval).toMatchObject({ status: 'error' })
  expect(Object.keys((await loadManifest(root)).documents)).toHaveLength(0)
  await absent(path.join(root, 'Sources'))
  await absent(path.join(root, 'content'))
})
