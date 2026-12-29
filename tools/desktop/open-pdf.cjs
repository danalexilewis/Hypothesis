const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const limit = 100 * 1024 * 1024

async function readBounded(file) {
  const handle = await fs.open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > limit) throw new Error('PDF too large')
    const chunks = []
    let size = 0
    for (;;) {
      const chunk = Buffer.allocUnsafe(Math.min(1024 * 1024, limit + 1 - size))
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null)
      if (!bytesRead) break
      size += bytesRead
      if (size > limit) throw new Error('PDF too large')
      chunks.push(chunk.subarray(0, bytesRead))
    }
    return Buffer.concat(chunks, size)
  } finally { await handle.close() }
}

// The external PDF app receives a private copy of exactly the indexed bytes.
async function openVerifiedPdf(root, state, id, openPath) {
  if (typeof id !== 'string' || !/^[a-z0-9]+(?:[/-][a-z0-9]+)*$/.test(id)) return { ok: false, message: 'This paper is unavailable.' }
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'library/manifest.json'), 'utf8'))
    const document = Object.hasOwn(manifest.documents || {}, id) ? manifest.documents[id] : null
    if (!document || typeof document.pdfPath !== 'string' || !/^[a-f0-9]{64}$/.test(document.sourceSha256)) return { ok: false, message: 'This paper is unavailable.' }
    const bytes = await readBounded(document.pdfPath)
    if (digest(bytes) !== document.sourceSha256) {
      return { ok: false, message: 'The PDF changed. Import it again before opening it.' }
    }
    const parent = path.join(state, 'opened-pdfs')
    await fs.mkdir(parent, { recursive: true, mode: 0o700 })
    const folder = await fs.mkdtemp(path.join(parent, 'paper-'))
    const file = path.join(folder, 'paper.pdf')
    try {
      await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 })
      const error = await openPath(file)
      if (error) throw new Error('Could not open the PDF app.')
      return { ok: true }
    } catch (error) {
      await fs.rm(folder, { recursive: true, force: true })
      throw error
    }
  } catch { return { ok: false, message: 'Could not open this PDF. Check that the original is available.' } }
}

// Copies remain available to the external viewer after Hypothesis closes.
async function removeOldOpenedPdfs(state, now = Date.now()) {
  const parent = path.join(state, 'opened-pdfs')
  const entries = await fs.readdir(parent, { withFileTypes: true }).catch(() => [])
  await Promise.all(entries.filter(entry => entry.isDirectory() && /^paper-[A-Za-z0-9]+$/.test(entry.name)).map(async entry => {
    const folder = path.join(parent, entry.name)
    const info = await fs.stat(folder).catch(() => null)
    if (info && now - info.mtimeMs > 24 * 60 * 60_000) await fs.rm(folder, { recursive: true, force: true })
  }))
}

module.exports = { openVerifiedPdf, removeOldOpenedPdfs }
