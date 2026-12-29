import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { PdfPreviews, PreviewResult } from './preview'
import { sha256 } from './paths'
import { loadManifest } from './store'

function preferencesPath(root: string) {
  return path.join(process.env.HYPOTHESIS_STATE_DIR ?? path.join(/* turbopackIgnore: true */ root, 'library'), 'downloads.json')
}

export async function downloadFolder(root: string): Promise<string> {
  try {
    const saved = JSON.parse(await readFile(preferencesPath(root), 'utf8')) as { folder?: unknown }
    if (typeof saved.folder === 'string' && path.isAbsolute(saved.folder)) return saved.folder
  } catch { /* Use the app's Papers folder until a folder is chosen. */ }
  return path.join(root, 'Papers')
}

export async function setDownloadFolder(root: string, folder: string): Promise<void> {
  if (!path.isAbsolute(folder) || folder.length > 4096 || !(await stat(folder)).isDirectory()) {
    throw new Error('Choose an existing folder.')
  }
  const file = preferencesPath(root)
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify({ folder: path.resolve(folder) }) + '\n', { mode: 0o600 })
  await rename(temporary, file)
}

type Candidate = Extract<PreviewResult, { status: 'ready' }> & { modifiedAt: string }

async function filesInDownloads(root: string) {
  const folder = await downloadFolder(root)
  // This is the user's runtime-selected folder, not build-time application data.
  const entries = await readdir(/* turbopackIgnore: true */ folder, { withFileTypes: true })
  const files = await Promise.all(entries.filter(entry => entry.isFile() && /\.pdf$/i.test(entry.name)).map(async entry => {
    const file = path.join(folder, entry.name)
    const info = await stat(file).catch(() => null)
    return info?.isFile() ? { file, time: info.mtimeMs, size: info.size } : null
  }))
  return files.filter((item): item is { file: string; time: number; size: number } => Boolean(item)).sort((a, b) => b.time - a.time || a.file.localeCompare(b.file))
}

function fingerprint(files: { file: string; time: number; size: number }[]): string {
  return sha256(JSON.stringify(files.map(({ file, time, size }) => [file, time, size])))
}

export async function downloadSignature(root: string): Promise<string> {
  return fingerprint(await filesInDownloads(root))
}

/** Only screened details leave the server. Unsafe file names and text are never returned. */
export async function listDownloads(root: string, previews: PdfPreviews, offset = 0) {
  const ordered = await filesInDownloads(root)
  const imported = new Set(Object.values((await loadManifest(root)).documents).map(document => document.sourceSha256))
  const slice = ordered.slice(offset, offset + 8)
  const candidates: Candidate[] = []
  let unavailable = 0
  // Two files at once bounds the number of Poppler processes for large folders.
  for (let i = 0; i < slice.length; i += 2) {
    const batch = await Promise.all(slice.slice(i, i + 2).map(async item => ({
      result: await previews.preview(item.file), modifiedAt: new Date(item.time).toISOString(),
    })))
    for (const { result, modifiedAt } of batch) {
      if (result.status === 'ready') {
        const hash = previews.candidateHash(result.token)
        if (hash && imported.has(hash)) previews.discard(result.token)
        else { if (hash) imported.add(hash); candidates.push({ ...result, modifiedAt }) }
      } else unavailable += 1
    }
  }
  return { candidates, unavailable, signature: fingerprint(ordered), nextOffset: offset + slice.length < ordered.length ? offset + slice.length : null }
}
