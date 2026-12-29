const fs = require('node:fs/promises')
const { constants } = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')

const formats = {
  markdown: { extension: 'md', mime: 'text/markdown; charset=utf-8', limit: 4 * 1024 * 1024 },
  text: { extension: 'txt', mime: 'text/plain; charset=utf-8', limit: 4 * 1024 * 1024 },
  docx: { extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', limit: 20 * 1024 * 1024 },
}

// Only content-addressed local imports have an original file. Verify before exposing bytes.
async function readVerifiedSource(root, id) {
  if (typeof id !== 'string' || !/^local-[a-f0-9]{64}-(?:markdown|text|docx)$/.test(id)) throw new Error('Unavailable')
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'library', 'manifest.json'), 'utf8'))
  const document = Object.hasOwn(manifest.documents || {}, id) ? manifest.documents[id] : null
  const format = document && Object.hasOwn(formats, document.sourceFormat) ? formats[document.sourceFormat] : null
  if (!document || document.method !== 'local-text' || !format || !/^[a-f0-9]{64}$/.test(document.sourceSha256) || id !== `local-${document.sourceSha256}-${document.sourceFormat}`) throw new Error('Unavailable')
  const rootPath = path.resolve(root)
  const sourceDir = path.join(rootPath, 'Sources')
  const file = path.join(sourceDir, `${document.sourceSha256}.${format.extension}`)
  if (document.sourcePath !== file || await fs.realpath(sourceDir) !== path.join(await fs.realpath(rootPath), 'Sources')) throw new Error('Unavailable')
  const actualRoot = await fs.realpath(rootPath)
  const info = await fs.lstat(file)
  if (!info.isFile() || await fs.realpath(file) !== path.join(actualRoot, 'Sources', path.basename(file))) throw new Error('Unavailable')
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size < 1 || stat.size > format.limit) throw new Error('Unavailable')
    const chunks = []
    let size = 0
    for (;;) {
      const chunk = Buffer.allocUnsafe(Math.min(65536, format.limit + 1 - size))
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null)
      if (!bytesRead) break
      size += bytesRead
      if (size > format.limit) throw new Error('Unavailable')
      chunks.push(chunk.subarray(0, bytesRead))
    }
    const bytes = Buffer.concat(chunks, size)
    if (createHash('sha256').update(bytes).digest('hex') !== document.sourceSha256) throw new Error('Changed')
    return { bytes, extension: format.extension, mime: format.mime }
  } finally { await handle.close() }
}

async function openVerifiedSource(root, state, id, openPath) {
  try {
    const { bytes, extension } = await readVerifiedSource(root, id)
    const parent = path.join(state, 'opened-sources')
    await fs.mkdir(parent, { recursive: true, mode: 0o700 })
    if (!(await fs.lstat(parent)).isDirectory()) throw new Error('Unavailable')
    const folder = await fs.mkdtemp(path.join(parent, 'source-'))
    try {
      const file = path.join(folder, `original.${extension}`)
      await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 })
      if (await openPath(file)) throw new Error('Unavailable')
      return { ok: true }
    } catch (error) { await fs.rm(folder, { recursive: true, force: true }); throw error }
  } catch { return { ok: false, message: 'Could not open the original. It may be missing or changed.' } }
}

async function removeOldOpenedSources(state, now = Date.now()) {
  const parent = path.join(state, 'opened-sources')
  const info = await fs.lstat(parent).catch(() => null)
  if (!info?.isDirectory()) return
  const entries = await fs.readdir(parent, { withFileTypes: true }).catch(() => [])
  await Promise.all(entries.filter(entry => entry.isDirectory() && /^source-[A-Za-z0-9]+$/.test(entry.name)).map(async entry => {
    const folder = path.join(parent, entry.name)
    const info = await fs.lstat(folder).catch(() => null)
    if (info?.isDirectory() && now - info.mtimeMs > 24 * 60 * 60_000) await fs.rm(folder, { recursive: true, force: true })
  }))
}

module.exports = { readVerifiedSource, openVerifiedSource, removeOldOpenedSources }
