import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { stringify } from 'yaml'
import { z } from 'zod'
import { links, wordCount } from './links'
import { pageText } from './document'
import { isUnpagedSource } from './source-text'
import { parseFrontmatter } from './frontmatter'
import { notesDir, sha256, writeText } from './paths'
import { loadManifest } from './store'

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const passageSchema = z.object({
  referenceId: z.string().min(1),
  page: z.number().int().positive(),
  exact: z.string().min(1),
  start: z.number().int().nonnegative(),
  sourceSha256: z.string().length(64),
})
const highlightSchema = passageSchema.extend({ title: z.string() })
export type Highlight = z.infer<typeof highlightSchema>
export interface Note {
  id: string
  title: string
  body: string
  created: string
  updated: string
  highlights: Highlight[]
  revision: string
}

export function matchesHighlight(h: Highlight, text: string, sourceSha256: string) {
  return h.sourceSha256 === sourceSha256 && text.startsWith(h.exact, h.start)
}

export async function readNote(root: string, id: string): Promise<Note | null> {
  if (!slug.safeParse(id).success) return null
  const file = path.join(notesDir(root), id + '.md')
  try {
    const raw = await readFile(file, 'utf8')
    const parsed = parseFrontmatter(raw)
    const data = parsed?.data ?? {}
    const created =
      typeof data.created === 'string' && Number.isFinite(Date.parse(data.created))
        ? data.created
        : (await stat(file)).mtime.toISOString()
    return {
      id,
      created,
      updated: typeof data.updated === 'string' && Number.isFinite(Date.parse(data.updated)) ? data.updated : created,
      revision: sha256(raw),
      title: typeof data.title === 'string' ? data.title : id,
      body: (parsed?.body ?? raw).trim(),
      highlights: z.array(highlightSchema).parse(data.highlights ?? []),
    }
  } catch {
    return null
  }
}

export async function listNotes(root: string) {
  const names = await readdir(notesDir(root)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const files = names.filter((file) => file.endsWith('.md'))
  const found: (Note | null)[] = new Array(files.length)
  let next = 0
  // A bounded number of readers avoids one filesystem round-trip at a time without
  // opening every note at once. Preserve directory order for equal timestamps.
  await Promise.all(Array.from({ length: Math.min(16, files.length) }, async () => {
    while (next < files.length) {
      const index = next++
      found[index] = await readNote(root, files[index].slice(0, -3))
    }
  }))
  return found.filter((note): note is Note => note !== null).sort((a, b) => b.created.localeCompare(a.created))
}

// Highlights are annotations on immutable page text. Never write into the paper itself.
export async function saveNote(
  root: string,
  input: {
    title: string
    body: string
    highlight?: z.infer<typeof passageSchema>
    addTo?: { id: string; revision: string }
    edit?: { id: string; revision: string }
    /** Internal identifier for a new, reviewed network item. */
    newId?: string
    /** Retain the exact body of an explicitly reviewed network snapshot. */
    preserveBody?: boolean
  },
  canProceed?: () => boolean,
) {
  const target = input.edit ?? input.addTo
  if (input.newId && (target || !slug.safeParse(input.newId).success)) throw new Error('Invalid new note identifier.')
  if (input.preserveBody && (target || input.highlight)) throw new Error('A shared snapshot must be saved as a new note.')
  const existing = target ? await readNote(root, target.id) : null
  if (target && (!existing || target.revision !== existing.revision))
    throw new Error('This note changed on disk. Reload before editing it.')
  if (input.addTo && !input.highlight) throw new Error('Select a passage first.')
  const highlights = existing?.highlights ?? []
  let unpagedHighlight = false
  if (input.highlight) {
    if (input.edit) throw new Error('The original highlight cannot be replaced.')
    const h = input.highlight
    const doc = (await loadManifest(root)).documents[h.referenceId]
    if (!doc?.markdownPath || !h.exact.trim()) throw new Error('Select a passage in a library paper.')
    const parsed = parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))
    const text = pageText(parsed?.body ?? '', h.page, doc.method)
    unpagedHighlight = isUnpagedSource(doc.method)
    const highlight = { ...h, title: doc.title }
    if (text == null || !matchesHighlight(highlight, text, doc.sourceSha256))
      throw new Error('The selected words do not match this page. Reload the paper and select again.')
    if (
      highlights.some(
        (item) =>
          item.referenceId === h.referenceId &&
          item.page === h.page &&
          item.start === h.start &&
          item.exact === h.exact &&
          item.sourceSha256 === h.sourceSha256,
      )
    )
      throw new Error('This passage is already in that note.')
    highlights.push(highlight)
  }
  const first = highlights[0]
  const title =
    input.addTo && existing
      ? existing.title
      : input.title.trim() || (first ? first.title + (unpagedHighlight ? ' · Passage' : ' · Page ' + first.page) : '')
  const body = input.preserveBody ? input.body : [input.addTo ? existing?.body : '', input.body.trim()].filter(Boolean).join('\n\n')
  if (!title || (!body.trim() && !first)) throw new Error('Enter a title and some text.')
  const base = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '')
  const id =
    existing?.id ??
    input.newId ??
    (first || !base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(base) ? 'note-' + randomUUID() : base)
  const file = path.join(notesDir(root), id + '.md')
  const created = existing?.created ?? new Date().toISOString()
  const data: Record<string, unknown> = {
    title,
    kind: 'note',
    id,
    created,
    updated: new Date().toISOString(),
    wordCount: wordCount(body),
    linkedItems: [...new Set([...links(body), ...highlights.map((h) => '/references/' + h.referenceId)])],
    highlights: highlights.length ? highlights : undefined,
  }
  if (existing) {
    const previous = await readFile(file, 'utf8')
    if (sha256(previous) !== existing.revision) throw new Error('Reload the note before saving.')
    const custom = parseFrontmatter(previous)?.data ?? {}
    for (const key of Object.keys(custom)) {
      if (!Object.hasOwn(data, key)) data[key] = custom[key]
    }
  }
  const front = stringify(data, { lineWidth: 0 })
  const markdown = '---\n' + front + '---\n' + (input.preserveBody ? body : '\n' + body + '\n')
  await mkdir(notesDir(root), { recursive: true })
  if (canProceed && !canProceed()) throw new Error('Saving was cancelled.')
  if (existing) await writeText(file, markdown)
  else {
    try {
      await writeFile(file, markdown, { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST')
        throw new Error('A note with that title already exists. Choose another title.')
      throw error
    }
  }
  return { id, title }
}
