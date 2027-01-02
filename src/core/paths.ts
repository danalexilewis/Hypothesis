import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

export function hypothesisRoot(): string {
  return process.env.HYPOTHESIS_ROOT ?? process.cwd()
}

export function contentDir(root: string): string {
  return path.join(root, 'content')
}

export function libraryDir(root: string): string {
  return path.join(/* turbopackIgnore: true */ root, 'library')
}

export function referencesDir(root: string): string {
  return path.join(root, 'content', 'references')
}

// A PDF study is one folder, and its files carry the folder's name. Older studies are a flat `<id>.md` beside `<id>/figures`.
export function studyDir(root: string, id: string): string {
  return path.join(referencesDir(root), id)
}

export function studyMarkdownPath(root: string, id: string): string {
  return path.join(studyDir(root, id), `${path.basename(id)}.md`)
}

export function studyPdfPath(root: string, id: string): string {
  return path.join(studyDir(root, id), `${path.basename(id)}.pdf`)
}

export function legacyMarkdownPath(root: string, id: string): string {
  return `${studyDir(root, id)}.md`
}

export function notesDir(root: string): string {
  return path.join(root, 'content', 'notes')
}

export function handbookDir(root: string): string {
  return path.join(root, 'content', 'handbook')
}

export function projectsDir(root: string): string {
  return path.join(root, 'content', 'projects')
}

export function manifestPath(root: string): string {
  return path.join(libraryDir(root), 'manifest.json')
}

export function failuresPath(root: string): string {
  return path.join(libraryDir(root), 'failures.json')
}

export function receiptsPath(root: string): string {
  return path.join(libraryDir(root), 'receipts.json')
}

export function indexStatusPath(root: string): string {
  return path.join(process.env.HYPOTHESIS_STATE_DIR ?? libraryDir(root), 'index-status.json')
}

export function graphPath(root: string): string {
  return path.join(libraryDir(root), 'graph.json')
}

export function mcpTokenPath(root: string): string {
  return path.join(process.env.HYPOTHESIS_STATE_DIR ?? libraryDir(root), 'mcp-token')
}

export function sha256(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(file, 'utf8')
    return JSON.parse(raw) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw error
  }
}

export async function writeJson(file: string, value: unknown, mode?: number): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode })
  await rename(tmp, file)
}

export async function writeText(file: string, value: string | Buffer): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, value)
  await rename(tmp, file)
}
