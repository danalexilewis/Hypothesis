import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { handbookDir, lewisRoot, notesDir, projectsDir, referencesDir } from './paths'
import type { IndexStatus } from './types'

const exec = promisify(execFile)

function qmdBin(): string {
  const local = path.join(lewisRoot(), 'node_modules', '.bin', 'qmd')
  if (existsSync(local)) return local
  const home = process.env.HOME
  if (home) {
    const user = path.join(home, '.local', 'bin', 'qmd')
    if (existsSync(user)) return user
  }
  return 'qmd'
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
    await exec(qmdBin(), ['--version'], { timeout: 15_000 })
    return true
  } catch {
    return false
  }
}

const COLLECTION_MASK = '**/*.{md,mdx}'

export async function ensureCollections(root: string): Promise<void> {
  const collections: [string, string][] = [
    [referencesDir(root), 'references'],
    [handbookDir(root), 'handbook'],
    [notesDir(root), 'notes'],
    [projectsDir(root), 'projects'],
  ]
  const listed = await exec(qmdBin(), ['--index', 'lewis', 'collection', 'list'], { timeout: 30_000 })
    .then((result) => result.stdout)
    .catch(() => '')
  for (const [directory, name] of collections) {
    const section = listed.split(/\n(?=\S)/).find((block) => block.startsWith(`${name} `)) ?? ''
    if (section.includes(COLLECTION_MASK)) continue
    if (section) {
      await exec(qmdBin(), ['--index', 'lewis', 'collection', 'remove', name], { timeout: 30_000 }).catch(() => undefined)
    }
    await exec(qmdBin(), ['--index', 'lewis', 'collection', 'add', directory, '--name', name, '--mask', COLLECTION_MASK], {
      timeout: 60_000,
    })
  }
}

export async function qmdUpdate(root: string): Promise<void> {
  await ensureCollections(root)
  await exec(qmdBin(), ['--index', 'lewis', 'update'], { timeout: 180_000 })
}

export async function qmdSearch(query: string, limit: number): Promise<QmdHit[]> {
  const result = await exec(qmdBin(), ['--index', 'lewis', 'search', query, '--json', '-n', String(limit)], {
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
    const pageMatch = /Page (\d+)/.exec(snippet)
    return {
      title,
      href: hrefFor(collection, file, title),
      snippet,
      score: Number.isFinite(score) ? score : 0,
      collection,
      file,
      page: pageMatch ? Number(pageMatch[1]) : null,
    }
  })
}

function cleanPath(file: string): string {
  return file.split('?')[0]?.split('#')[0] ?? file
}

function collectionFrom(file: string, record: Record<string, unknown>): string {
  if (typeof record.collection === 'string') return record.collection
  if (file.includes('/references/')) return 'references'
  if (file.includes('/handbook/')) return 'handbook'
  if (file.includes('/notes/')) return 'notes'
  if (file.includes('/projects/')) return 'projects'
  return 'library'
}

function hrefFor(collection: string, file: string, title: string): string {
  const base = file.split('/').pop()?.replace(/\.(md|mdx)$/, '') ?? title
  if (collection === 'references') {
    const match = /content\/references\/(.+)\.md$/.exec(file)
    return `/references/${match?.[1] ?? base}`
  }
  if (collection === 'handbook') return base === 'index' ? '/handbook' : `/handbook/${base}`
  if (collection === 'notes') return `/notes/${base}`
  if (collection === 'projects') {
    const match = /content\/projects\/([^/]+)/.exec(file)
    return `/projects/${match?.[1] ?? base}`
  }
  return '/'
}

export function statusAfter(previous: IndexStatus, patch: Partial<IndexStatus>): IndexStatus {
  return { ...previous, ...patch }
}
