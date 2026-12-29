import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { libraryDir, readJson, writeJson } from './paths'
import { withLibraryMutation } from './library-mutation'
import { matchesHighlight, passageSchema, type Note } from './notes'
import { parseFrontmatter } from './frontmatter'
import { loadManifest } from './store'
import { pageText } from './document'
import { hasSensitiveContent } from './share-safety'
import { checkOriginal, matchesSourceText, ReadingError } from './source-integrity'
import {
  passageKey, readingOrder, samePassage,
  type Page, type Passage, type PrivateHighlight, type ReadingHighlight,
} from './reading'

const saved = passageSchema.extend({ annotation: z.string() })
const collection = z.object({ version: z.literal(1), highlights: z.array(saved) })
const file = (root: string) => path.join(libraryDir(root), 'highlights.json')

export async function privateHighlights(root: string): Promise<PrivateHighlight[]> {
  try {
    const data = await readJson<unknown>(file(root), { version: 1, highlights: [] })
    return collection.parse(data).highlights
  } catch {
    throw new ReadingError('Could not read private highlights. Check the library file before saving changes.')
  }
}

// Reading remains possible if this file is unavailable. Writes always use
// privateHighlights directly so they cannot replace a damaged collection.
export async function highlightsForReading(root: string) {
  try {
    return { entries: await privateHighlights(root), problem: undefined }
  } catch (error) {
    if (!(error instanceof ReadingError)) throw error
    return { entries: [], problem: error.message }
  }
}

// Notebook quotes remain owned by their original notes. Deriving these links
// at read time preserves quote numbers, including when a stale quote is skipped.
export function readingHighlights(
  id: string, sourceSha256: string, pages: Page[], entries: PrivateHighlight[], notes: Note[],
) {
  const result = new Map<string, ReadingHighlight>()
  const pageText = new Map(pages.map(p => [p.number, p.text]))
  let stale = 0
  function add(p: Passage) {
    if (p.referenceId !== id) return
    if (!matchesHighlight(p, pageText.get(p.page) ?? '', sourceSha256)) {
      stale++
      return
    }
    const key = passageKey(p)
    let item = result.get(key)
    if (!item) {
      const { page, start, exact, referenceId, sourceSha256 } = p
      item = { page, start, exact, referenceId, sourceSha256, saved: false, annotation: '', notes: [] }
      result.set(key, item)
    }
    return item
  }
  for (const entry of entries) {
    const h = add(entry)
    if (h) {
      h.saved = true
      h.annotation = entry.annotation
    }
  }
  for (const note of notes) {
    note.highlights.forEach((h, i) => {
      add(h)?.notes.push({ href: '/notes/' + note.id + '#quote-' + i, title: note.title, number: i + 1 })
    })
  }
  return { highlights: [...result.values()].sort(readingOrder), stale }
}

export const highlightChange = z.object({
  passage: passageSchema,
  edit: z.object({ previous: z.string(), annotation: z.string().max(100_000).nullable() }).optional(),
})

export async function saveHighlight(root: string, change: z.infer<typeof highlightChange>) {
  const { passage, edit } = highlightChange.parse(change)
  return withLibraryMutation(root, async () => {
    const doc = (await loadManifest(root)).documents[passage.referenceId]
    const parsed = doc?.markdownPath && parseFrontmatter(await readFile(doc.markdownPath, 'utf8'))
    const text = parsed ? pageText(parsed.body, passage.page, doc.method) : null
    if (!parsed || !text || !passage.exact.trim() || !matchesHighlight(passage, text, doc.sourceSha256) ||
      !matchesSourceText(parsed, doc.method, doc.sourceSha256))
      throw new ReadingError('The source or selected words changed. Check the passage before saving.')
    await checkOriginal(root, doc)
    if (hasSensitiveContent(passage.exact) || (edit?.annotation && hasSensitiveContent(edit.annotation)))
      throw new ReadingError('This passage or annotation may contain private data and cannot be saved.')
    const entries = await privateHighlights(root)
    const index = entries.findIndex(entry => samePassage(entry, passage))
    const existing = entries[index]
    if (edit && (existing?.annotation ?? '') !== edit.previous && existing?.annotation !== edit.annotation)
      throw new ReadingError('This annotation changed elsewhere. Copy your edits and reload before trying again.')
    if (edit?.annotation === null) {
      if (existing) {
        entries.splice(index, 1)
        await writeJson(file(root), { version: 1, highlights: entries }, 0o600)
      }
      return null
    }
    const annotation = edit?.annotation ?? existing?.annotation ?? ''
    if (existing?.annotation === annotation) return existing
    const entry = { ...passage, annotation }
    if (existing) entries[index] = entry
    else entries.push(entry)
    await writeJson(file(root), { version: 1, highlights: entries }, 0o600)
    return entry
  })
}
