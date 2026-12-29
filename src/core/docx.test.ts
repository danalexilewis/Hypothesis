import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it } from 'vitest'
import { extractDocx, MAX_DOCX_BYTES } from './docx'
import { TextPreviews } from './text-preview'
import { loadManifest } from './store'
import { parseFrontmatter } from './frontmatter'

// Minimal stored ZIP writer for synthetic test fixtures, with valid CRC-32.
function crc32(data: Buffer) {
  let crc = 0xffffffff
  for (const b of data) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)) }
  return (crc ^ 0xffffffff) >>> 0
}
function zip(entries: Record<string, string | Buffer>) {
  const local: Buffer[] = [], central: Buffer[] = []
  let offset = 0
  for (const [name, value] of Object.entries(entries)) {
    const n = Buffer.from(name), data = Buffer.isBuffer(value) ? value : Buffer.from(value), crc = crc32(data)
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42)
    local.push(l, n, data); central.push(c, n); offset += l.length + n.length + data.length
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}
const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const doc = (content: string, root = 'document') => `<w:${root} xmlns:w="${ns}">${content}</w:${root}>`
const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
function fixture(extra: Record<string, string | Buffer> = {}, body = paragraph('Study introduction.')) {
  return zip({ '[Content_Types].xml': '<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', '_rels/.rels': '<Relationships/>', 'word/document.xml': doc(`<w:body>${body}</w:body>`), ...extra })
}
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function setup() {
  const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-docx-')); roots.push(dir)
  return { dir, root: path.join(dir, 'library'), file: path.join(dir, 'study.docx'), previews: new TextPreviews(path.join(dir, 'library')) }
}

it('extracts body, tables, headers, footnotes and comments deterministically', async () => {
  const bytes = fixture({ 'word/header1.xml': doc(paragraph('Header'), 'hdr'), 'word/footnotes.xml': doc(paragraph('Footnote'), 'footnotes'), 'word/comments.xml': doc(paragraph('Comment'), 'comments') }, paragraph('Body') + '<w:tbl><w:tr><w:tc>' + paragraph('Table cell') + '</w:tc></w:tr></w:tbl>')
  const text = await extractDocx(bytes, () => true)
  for (const part of ['Body', 'Table cell', 'Header', 'Footnote', 'Comment']) expect(text).toContain(part)
  expect(await extractDocx(bytes, () => true)).toBe(text)
})

it('supports the strict WordprocessingML namespace', async () => {
  const strict = doc('<w:body>' + paragraph('Strict document text.') + '</w:body>').replace(ns, 'http://purl.oclc.org/ooxml/wordprocessingml/main')
  expect(await extractDocx(fixture({ 'word/document.xml': strict }), () => true)).toContain('Strict document text.')
})

it('stores original Word bytes only after approval and preserves the previewed extraction', async () => {
  const { root, file, previews } = await setup()
  const bytes = fixture({}, paragraph('First paragraph') + paragraph('Second paragraph'))
  await writeFile(file, bytes)
  const preview = await previews.preview(file)
  expect(preview).toMatchObject({ status: 'ready', format: 'docx', limitations: expect.stringContaining('not shown or OCR-screened') })
  if (preview.status !== 'ready') throw new Error('preview failed')
  expect(Object.keys((await loadManifest(root)).documents)).toHaveLength(0)
  const result = await previews.approve(preview.token, 'Word study')
  if (result.status !== 'approved') throw new Error('approval failed')
  const document = (await loadManifest(root)).documents[result.result.id]
  expect(document.sourceFormat).toBe('docx')
  expect(await readFile(document.sourcePath!)).toEqual(bytes)
  expect(parseFrontmatter(await readFile(document.markdownPath, 'utf8'))?.body).toBe('\n' + preview.body)
})

it('refuses clinical identifiers in split runs, header, comments and XML attributes', async () => {
  const cases = [
    fixture({}, '<w:p><w:r><w:t>Clinic </w:t></w:r><w:r><w:t>letter MRN ABC123</w:t></w:r></w:p>'),
    fixture({ 'word/header1.xml': doc(paragraph('Clinic letter MRN ABC123'), 'hdr') }),
    fixture({ 'word/comments.xml': doc(paragraph('Clinic letter MRN ABC123'), 'comments') }),
    fixture({ 'docProps/custom.xml': '<properties value="Clinic&#32;letter MRN ABC123"/>' }),
    fixture({ 'word/_rels/document.xml.rels': '<Relationships><Relationship Target="Clinic%20letter%20MRN%20ABC123"/></Relationships>' }),
  ]
  for (const bytes of cases) {
    const { root, file, previews } = await setup(); await writeFile(file, bytes)
    expect(await previews.preview(file)).toMatchObject({ status: 'refused' })
    await expect(readFile(path.join(root, 'library/manifest.json'))).rejects.toThrow()
  }
})

it('rejects malformed, bomb-sized and unsafe archives', async () => {
  const badSize = fixture(); const central = badSize.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); badSize.writeUInt32LE(20 * 1024 * 1024, central + 24)
  const cases = [Buffer.from('not a zip'), badSize, fixture({ 'word/media/image.png': Buffer.from('image') }), fixture({ 'word/embeddings/object.bin': Buffer.from('object') }), fixture({ 'word/embeddings/object.xml': '<x/>' }), fixture({ 'word/vbaProject.bin': Buffer.from('macro') }), fixture({ 'docProps/custom.xml': '<!DOCTYPE x [<!ENTITY e "secret">]><x>&e;</x>' })]
  for (const bytes of cases) await expect(extractDocx(bytes, () => true)).rejects.toThrow()
})

it('accepts a bounded image and keeps external hyperlinks inert', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aN0AAAAASUVORK5CYII=', 'base64')
  const bytes = fixture({
    'word/media/image1.png': png,
    'word/_rels/document.xml.rels': '<Relationships><Relationship TargetMode="External" Target="https://example.org/reference"/></Relationships>',
  }, paragraph('Text beside a figure.') + '<w:p><w:r><w:drawing/></w:r></w:p>')
  const { root, file, previews } = await setup()
  await writeFile(file, bytes)
  const preview = await previews.preview(file)
  expect(preview).toMatchObject({ status: 'ready', format: 'docx', body: expect.stringContaining('Text beside a figure.'), limitations: expect.stringContaining('not shown or OCR-screened') })
  if (preview.status !== 'ready') throw new Error('preview failed')
  const result = await previews.approve(preview.token, 'Study')
  if (result.status !== 'approved') throw new Error('approval failed')
  const saved = (await loadManifest(root)).documents[result.result.id]
  expect(await readFile(saved.sourcePath!)).toEqual(bytes)
  expect(parseFrontmatter(await readFile(saved.markdownPath, 'utf8'))?.body).toBe('\n' + preview.body)
})

it('rejects changed DOCX bytes after preview', async () => {
  const { root, file, previews } = await setup()
  await writeFile(file, fixture())
  const preview = await previews.preview(file)
  if (preview.status !== 'ready') throw new Error('preview failed')
  await writeFile(file, fixture({}, paragraph('Changed.')))
  expect(await previews.approve(preview.token, 'Study')).toMatchObject({ status: 'changed' })
  expect(Object.keys((await loadManifest(root)).documents)).toHaveLength(0)
})

it('allows a DOCX larger than the text limit with a bounded image', async () => {
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aN0AAAAASUVORK5CYII=', 'base64')
  const data = Buffer.alloc(5 * 1024 * 1024, 0x78)
  const type = Buffer.from('tEXt')
  const chunk = Buffer.alloc(12 + data.length)
  chunk.writeUInt32BE(data.length); type.copy(chunk, 4); data.copy(chunk, 8); chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 8 + data.length)
  const png = Buffer.concat([original.subarray(0, -12), chunk, original.subarray(-12)])
  const bytes = fixture({ 'word/media/figure.png': png })
  expect(bytes.length).toBeGreaterThan(4 * 1024 * 1024)
  const { file, previews } = await setup(); await writeFile(file, bytes)
  expect(await previews.preview(file)).toMatchObject({ status: 'ready', format: 'docx' })
}, 30000)

it('enforces the DOCX input, XML part and extracted text limits', async () => {
  await expect(extractDocx(Buffer.alloc(MAX_DOCX_BYTES + 1), () => true)).rejects.toThrow()
  await expect(extractDocx(fixture({ 'word/settings.xml': '<x>' + 'a'.repeat(4 * 1024 * 1024) + '</x>' }), () => true)).rejects.toThrow()
  const chunk = 'a'.repeat(2 * 1024 * 1024 + 1)
  const bytes = fixture({ 'word/header1.xml': doc(paragraph(chunk), 'hdr') }, paragraph(chunk))
  await expect(extractDocx(bytes, () => true)).rejects.toThrow()
}, 30000)
