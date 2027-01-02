import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { handbookDir, hypothesisRoot, notesDir, referencesDir, studyPdfPath } from './paths'
import type { IndexStatus } from './types'

const exec = promisify(execFile)

function qmdBin(): string {
  const local = path.join(hypothesisRoot(), 'node_modules', '.bin', 'qmd')
  if (existsSync(local)) return local
  const source = path.join(process.cwd(), 'node_modules', '.bin', 'qmd')
  if (existsSync(source)) return source
  const home = process.env.HOME
  if (home) {
    const user = path.join(home, '.local', 'bin', 'qmd')
    if (existsSync(user)) return user
  }
  return 'qmd'
}

export function resolveQmd(): { command: string; args: string[] } {
  const isolated = path.join(process.cwd(), 'tools', '.qmd', 'node_modules', '@tobilu', 'qmd', 'dist', 'cli', 'qmd.js')
  const entry = process.env.HYPOTHESIS_QMD_CLI ?? (existsSync(isolated) ? isolated : undefined)
  return entry ? { command: process.execPath, args: [entry] } : { command: qmdBin(), args: [] }
}

// An exported app ships the qmd JavaScript entry point and the Node runtime.
// Pass arguments directly so Windows never needs a shell or an npm shim.
function runQmd(args: string[], options: { timeout: number; maxBuffer?: number }) {
  const resolved = resolveQmd()
  return exec(resolved.command, [...resolved.args, ...args], { ...options, windowsHide: true })
}

export interface QmdHit {
  title: string
  href: string
  snippet: string
  score: number
  collection: string
  file: string
  page: number | null
}

export async function qmdAvailable(): Promise<boolean> {
  try {
    await runQmd(['--version'], { timeout: 15_000 })
    return true
  } catch {
    return false
  }
}

const COLLECTION_MASK = '**/*.{md,mdx}'

type QmdRunner = (args: string[], options: { timeout: number; maxBuffer?: number }) => Promise<{ stdout: string }>

export async function ensureCollections(root: string, run: QmdRunner = runQmd): Promise<void> {
  const collections: [string, string][] = [
    [referencesDir(root), 'references'],
    [handbookDir(root), 'handbook'],
    [notesDir(root), 'notes'],
  ]
  const listed = await run(['--index', 'hypothesis', 'collection', 'list'], { timeout: 30_000 })
    .then((result) => result.stdout)
    .catch(() => '')
  // Retire only the collection configuration, never the underlying files.
  if (listed.split(/\n(?=\S)/).some((block) => block.startsWith('projects '))) {
    await run(['--index', 'hypothesis', 'collection', 'remove', 'projects'], { timeout: 30_000 })
  }
  const sections = listed.split(/\n(?=\S)/)
  const canonical = (value: string) => realpath(value).catch(() => path.resolve(value))
  const existing = await Promise.all(collections.map(async ([directory, name]) => {
    const section = sections.find((block) => block.startsWith(`${name} `)) ?? ''
    if (!section.includes(COLLECTION_MASK)) return { section, matches: false }
    const shown = await run(['--index', 'hypothesis', 'collection', 'show', name], { timeout: 30_000 }).then(result => result.stdout).catch(() => '')
    const configured = /^\s*Path:\s*(.+?)\s*$/m.exec(shown)?.[1]
    return { section, matches: !!configured && await canonical(configured) === await canonical(directory) }
  }))
  for (let index = 0; index < collections.length; index++) {
    const [directory, name] = collections[index]
    const { section, matches } = existing[index]
    if (matches) continue
    if (section) {
      await run(['--index', 'hypothesis', 'collection', 'remove', name], { timeout: 30_000 })
    }
    await run(['--index', 'hypothesis', 'collection', 'add', directory, '--name', name, '--mask', COLLECTION_MASK], {
      timeout: 60_000,
    })
  }
}

export async function qmdUpdate(root: string): Promise<void> {
  await ensureCollections(root)
  await runQmd(['--index', 'hypothesis', 'update'], { timeout: 180_000 })
}

export async function qmdSearch(query: string, limit: number, collection?: 'references' | 'notes' | 'handbook'): Promise<QmdHit[]> {
  const result = await runQmd(['--index', 'hypothesis', 'search', query, '--json', '-n', String(limit),
    ...(collection ? ['-c', collection] : [])], {
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  })
  return parseQmdJson(result.stdout)
}

export function parseQmdJson(stdout: string): QmdHit[] {
  const start = stdout.indexOf('[')
  const end = stdout.lastIndexOf(']')
  if (start < 0 || end < start) return []
  const parsed: unknown = JSON.parse(stdout.slice(start, end + 1))
  if (!Array.isArray(parsed)) return []
  return parsed.map((item) => {
    const record = item as Record<string, unknown>
    const file = cleanPath(String(record.file ?? record.path ?? record.filepath ?? ''))
    const collection = collectionFrom(file, record)
    const title = String(record.title ?? record.docid ?? file)
    const snippet = String(record.snippet ?? record.context ?? record.body ?? '')
    const score = typeof record.score === 'number' ? record.score : Number(record.score ?? 0)
    return {
      title,
      href: hrefFor(collection, file, title),
      snippet,
      score: Number.isFinite(score) ? score : 0,
      collection,
      file,
      page: snippetPage(snippet, record.line),
    }
  }).filter((hit) => hit.collection !== 'projects')
}

function snippetPage(snippet: string, line: unknown): number | null {
  // QMD's context can include the next page heading after the matched line.
  const start = /^@@ -(\d+),/.exec(snippet)
  if (start && typeof line === 'number') {
    const count = line - Number(start[1]) + 1
    if (count < 1) return null
    const throughMatch = snippet.split('\n').slice(1, count + 1)
    if (throughMatch.length !== count) return null
    const heading = throughMatch.reverse().find(text => /^## Page \d+\s*$/.test(text))
    return heading ? Number(heading.slice(8)) : null
  }
  const headings = [...snippet.matchAll(/^## Page (\d+)\s*$/gm)]
  return headings.length === 1 && snippet.trimStart().startsWith('## Page ') ? Number(headings[0][1]) : null
}

function cleanPath(file: string): string {
  return file.replace(/\\/g, '/').split(/[?#]/)[0]
}

function collectionFrom(file: string, record: Record<string, unknown>): string {
  if (typeof record.collection === 'string') return record.collection
  if (file.includes('/references/')) return 'references'
  if (file.includes('/handbook/')) return 'handbook'
  if (file.includes('/notes/')) return 'notes'
  if (file.includes('/projects/')) return 'projects'
  return 'library'
}

// A study folder holds `<name>/<name>.md` beside its PDF. Without the PDF, both parts belong to an older study's id.
function studyId(relative: string): string {
  const folder = /^((?:.*\/)?([^/]+))\/\2$/.exec(relative)?.[1]
  return folder && existsSync(studyPdfPath(hypothesisRoot(), folder)) ? folder : relative
}

function hrefFor(collection: string, file: string, title: string): string {
  const base = file.split('/').pop()?.replace(/\.(md|mdx)$/, '') ?? title
  if (collection === 'references') {
    const id = /(?:^|\/)references\/(.+)\.md$/.exec(file)?.[1]
    return `/references/${id ? studyId(id) : base}`
  }
  if (collection === 'handbook') return base === 'index' ? '/handbook' : `/handbook/${base}`
  if (collection === 'notes') return `/notes/${base}`
  if (collection === 'projects') {
    const match = /(?:^|\/)projects\/([^/]+)/.exec(file)
    return `/projects/${match?.[1] ?? base}`
  }
  return '/'
}

export function statusAfter(previous: IndexStatus, patch: Partial<IndexStatus>): IndexStatus {
  return { ...previous, ...patch }
}
