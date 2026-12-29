import * as yauzl from 'yauzl'
import { SaxesParser } from 'saxes'

const MAX_ENTRIES = 256
export const MAX_DOCX_BYTES = 20 * 1024 * 1024
const MAX_UNCOMPRESSED = 64 * 1024 * 1024
const MAX_XML_BYTES = 4 * 1024 * 1024
const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_EXTRACTED_BYTES = 4 * 1024 * 1024
export const DOCX_LIMITATIONS = 'Word text is extracted locally, including tables, headers, footers, footnotes, endnotes and comments. Formatting is simplified; fields and other non-text content may be omitted. Images and figures are not shown or OCR-screened; check the original for sensitive material before approval. Embedded objects and macros are not supported; links are never fetched.'

/** Screen an Office Open XML package without extracting files to disk. */
export async function extractDocx(bytes: Buffer, safe: (value: string) => boolean): Promise<string> {
  if (!bytes.length || bytes.length > MAX_DOCX_BYTES) throw new Error('invalid')
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => yauzl.fromBuffer(bytes, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true, autoClose: false }, (err, file) => err || !file ? reject(err ?? new Error('invalid')) : resolve(file)))
  const parts = new Map<string, string>()
  const entryNames = new Set<string>()
  let total = 0, count = 0
  try {
    if (!safe(zip.comment)) throw new Error('sensitive')
    await new Promise<void>((resolve, reject) => {
      let failed = false
      const fail = (err: unknown) => { if (!failed) { failed = true; reject(err) } }
      zip.on('error', fail)
      zip.on('end', () => { if (!failed) resolve() })
      zip.on('entry', entry => {
        void (async () => {
          if (++count > MAX_ENTRIES || entry.isEncrypted() || (entry.uncompressedSize > 0 && entry.uncompressedSize > Math.max(entry.compressedSize, 1) * 100)) throw new Error('invalid')
          total += entry.uncompressedSize
          if (total > MAX_UNCOMPRESSED) throw new Error('invalid')
          const name = entry.fileName
          if (!safe(name) || !safe(entry.fileComment)) throw new Error('sensitive')
          if (name.startsWith('/') || name.includes('\\') || name.split('/').some((part: string) => part === '..' || part === '.') || /[\x00-\x1f\x7f]/.test(name)) throw new Error('invalid')
          if (name.endsWith('/')) { zip.readEntry(); return }
          const key = name.toLowerCase()
          if (/(?:^|\/)(?:embeddings|activex|vbaproject|customui)(?:\/|\.|$)/i.test(key)) throw new Error('unsupported')
          if (entryNames.has(key)) throw new Error('unsupported')
          entryNames.add(key)
          const image = /^word\/media\/[^/]+\.(?:png|jpe?g|gif|webp)$/.test(key)
          if (!image && !/\.(?:xml|rels)$/i.test(name)) throw new Error('unsupported')
          const limit = image ? MAX_IMAGE_BYTES : MAX_XML_BYTES
          if (entry.uncompressedSize > limit) throw new Error('invalid')
          const stream = await new Promise<NodeJS.ReadableStream>((res, rej) => zip.openReadStream(entry, (err, value) => err || !value ? rej(err ?? new Error('invalid')) : res(value)))
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of stream as AsyncIterable<Buffer>) { size += chunk.length; if (size > entry.uncompressedSize || size > limit) throw new Error('invalid'); chunks.push(chunk) }
          if (size !== entry.uncompressedSize) throw new Error('invalid')
          const data = Buffer.concat(chunks)
          if (image) {
            if (!validImage(key, data) || !safe(data.toString('latin1')) || !safe(data.toString('utf8'))) throw new Error('unsupported')
          } else {
            const xml = new TextDecoder('utf-8', { fatal: true }).decode(data)
            parts.set(key, xml)
          }
          zip.readEntry()
        })().catch(fail)
      })
      zip.readEntry()
    })
  } finally { zip.close() }
  const types = parts.get('[content_types].xml')
  const document = parts.get('word/document.xml')
  if (!types || !document || !parts.has('_rels/.rels')) throw new Error('invalid')
  if (!/application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document\.main\+xml/i.test(types) || /macroenabled|vbaProject|oleObject|activeX|attachedTemplate/i.test([...parts.values()].join('\n'))) throw new Error('unsupported')

  const output = new Map<string, string>()
  for (const [name, xml] of parts) {
    let joined = '', spaced = '', textOnly = '', compact = '', visible = '', inText = 0, paragraphs = 0, documentRoot = false
    const parser = new SaxesParser({ xmlns: true })
    parser.on('doctype', () => { throw new Error('unsupported') })
    parser.on('opentag', tag => {
      const local = tag.local.toLowerCase()
      if (tag.local === 'document' && ['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(tag.uri)) documentRoot = true
      if (['object', 'oleobject', 'altchunk'].includes(local)) throw new Error('unsupported')
      for (const attr of Object.values(tag.attributes)) {
        joined += attr.value; spaced += ` ${attr.value} `
      }
      if (local === 't' || local === 'deltext') inText++
      if (local === 'tab') visible += '\t'
      if (local === 'br' || local === 'cr') visible += '\n'
      if (local === 'p') paragraphs++
    })
    const text = (value: string) => { textOnly += value; compact += value.trim(); joined += value; spaced += ` ${value} `; if (inText) visible += value }
    parser.on('text', text)
    parser.on('cdata', text)
    parser.on('closetag', tag => {
      const local = tag.local.toLowerCase()
      if (local === 't' || local === 'deltext') inText--
      if (local === 'p') visible += '\n'
      if (local === 'tc') visible += '\t'
      if (local === 'tr') visible += '\n'
    })
    parser.write(xml).close()
    if (!safe(xml) || !safe(textOnly) || !safe(compact) || !safe(joined) || !safe(spaced) || !safe(visible)) throw new Error('sensitive')
    if (name === 'word/document.xml' && !documentRoot) throw new Error('invalid')
    if (paragraphs && /^word\/(?:document|header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/.test(name)) output.set(name, visible)
  }
  if (!output.has('word/document.xml')) throw new Error('invalid')
  const names = [...output.keys()].sort((a, b) => a === 'word/document.xml' ? -1 : b === 'word/document.xml' ? 1 : a.localeCompare(b, 'en'))
  const text = names.map(name => output.get(name)!).join('\n')
  if (!text.trim() || Buffer.byteLength(text) > MAX_EXTRACTED_BYTES || !safe(text)) throw new Error('invalid')
  return text
}

function validImage(name: string, data: Buffer): boolean {
  if (name.endsWith('.png')) return data.length >= 45 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && data.subarray(12, 16).toString('ascii') === 'IHDR' && data.subarray(-8, -4).toString('ascii') === 'IEND'
  if (/\.jpe?g$/.test(name)) return data.length >= 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff && data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9
  if (name.endsWith('.gif')) return data.length >= 14 && ['GIF87a', 'GIF89a'].includes(data.subarray(0, 6).toString('ascii')) && data[data.length - 1] === 0x3b
  return name.endsWith('.webp') && data.length >= 20 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP' && data.readUInt32LE(4) + 8 === data.length
}
