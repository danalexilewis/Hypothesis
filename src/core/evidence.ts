import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseFrontmatter } from './frontmatter'
import { highlightsForReading, readingHighlights, saveHighlight } from './highlights'
import { checkOriginal, matchesSourceText, mismatch, missing, ReadingError } from './source-integrity'
import { listNotes } from './notes'
import { sha256 } from './paths'
import { passageKey, passageLocation, textBlocks, type Selection } from './reading'
import { isUnpagedSource, studyPages } from './source-text'
import { loadManifest } from './store'
import { workSchema } from './citation-types'
import type { ManifestDocument } from './types'
import type {
  ChosenEvidence, CitationTarget, EvidenceMatch, EvidencePreview, EvidenceResults, EvidenceSource, Work,
} from './citation-types'

const badRange = 'The words at the saved location could not be verified. Check the original source.'

function metadata(document: ManifestDocument, data: Record<string, unknown>, text: string): Work {
  let fields: Record<string, unknown> = {}
  // Treat source front matter as suggestions only. It is part of the immutable source.
  if (document.sourceFormat === 'markdown' && /^---\r?\n/.test(text)) {
    try {
      fields = parseFrontmatter(text.slice(0, 64_000).replace(/\r\n/g, '\n'))?.data ?? {}
    } catch { /* An unfamiliar header must not prevent reading the work. */ }
  }
  const citation = data.citation as Record<string, unknown> | undefined
  const author = typeof fields.author === 'string' ? fields.author.trim() : undefined
  const year = /^(\d{4})(?:\b|$)/.exec(String(fields.year ?? fields.date ?? citation?.publishedAt ?? ''))?.[1]
  const unverified = ['shared-text', 'shared-markdown', 'transcription'].includes(document.method)
  const work = { title: document.title, sourceSha256: document.sourceSha256, unverified: unverified || undefined }
  const suggested = workSchema.safeParse({ ...work, author, year, url: citation?.url })
  return suggested.success ? suggested.data : work
}

async function readSource(document: ManifestDocument): Promise<EvidenceSource> {
  const parsed = parseFrontmatter(await readFile(document.markdownPath, 'utf8'))
  if (!parsed || !matchesSourceText(parsed, document.method, document.sourceSha256)) throw new ReadingError(mismatch)
  const method = document.method
  const pages = studyPages(parsed.body, method)
  if (!pages.length) throw new ReadingError(mismatch)
  return { referenceId: document.id, work: metadata(document, parsed.data, pages[0].text), pages, method }
}

function originalWords(source: EvidenceSource, page: number, start: number, length: number) {
  const text = source.pages.find(p => p.number === page)?.text
  if (!text || start < 0 || length < 1 || length > text.length - start) throw new ReadingError(badRange)
  const exact = text.slice(start, start + length)
  if (!exact.trim()) throw new ReadingError(badRange)
  return exact
}

export async function previewEvidence(
  root: string, referenceId: string, sourceSha256: string, passage?: Selection,
): Promise<EvidencePreview> {
  const doc = (await loadManifest(root)).documents[referenceId]
  if (!doc?.markdownPath || doc.sourceSha256 !== sourceSha256) throw new ReadingError(mismatch)
  const source = await readSource(doc)
  if (passage && originalWords(source, passage.page, passage.start, passage.exact.length) !== passage.exact)
    throw new ReadingError(badRange)
  return { source, passage }
}

export async function attachEvidence(
  root: string, referenceId: string, sourceSha256: string, passage?: Selection,
): Promise<ChosenEvidence> {
  const { source } = await previewEvidence(root, referenceId, sourceSha256, passage)
  const target: CitationTarget = { id: randomUUID(), sourceSha256 }
  if (!passage) {
    const doc = (await loadManifest(root)).documents[referenceId]
    if (!doc || doc.sourceSha256 !== sourceSha256) throw new ReadingError(mismatch)
    await checkOriginal(root, doc)
  } else {
    const { page, start, exact } = passage
    await saveHighlight(root, { passage: { referenceId, sourceSha256, page, start, exact } })
    target.range = { ...(isUnpagedSource(source.method) ? {} : { page }), start, length: exact.length, sha256: sha256(exact) }
  }
  return { work: source.work, target }
}

export async function inspectEvidence(root: string, work: Work, target: CitationTarget): Promise<EvidencePreview> {
  if (work.sourceSha256 !== target.sourceSha256) throw new ReadingError(badRange)
  const docs = Object.values((await loadManifest(root)).documents)
  const doc = docs.find(d => d.sourceSha256 === work.sourceSha256)
  if (!doc) throw new ReadingError(docs.some(d => d.title === work.title) ? mismatch : missing)
  // The manifest identifies the approved file. Verify retained bytes as well as
  // the reader text when opening a citation. A peer's claimed digest is never used.
  await checkOriginal(root, doc)
  const source = await readSource(doc)
  if (!target.range) return { source }
  const { start, length, sha256: fingerprint } = target.range
  const page = target.range.page ?? (isUnpagedSource(source.method) ? 1 : undefined)
  if (!page) throw new ReadingError(badRange)
  const exact = originalWords(source, page, start, length)
  if (sha256(exact) !== fingerprint) throw new ReadingError(badRange)
  return { source, passage: { page, start, exact } }
}

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' })

// QMD identifies candidate documents only. Every displayed passage is a slice
// of the local source, including the whitespace and punctuation inside it.
export async function findEvidence(
  root: string,
  query: string,
  index: { ids: string[]; ok: boolean; more?: boolean },
): Promise<EvidenceResults> {
  const [{ documents }, { entries, problem }, notes] = await Promise.all([loadManifest(root), highlightsForReading(root), listNotes(root)])
  const saved: EvidenceMatch[] = []
  const works: EvidenceMatch[] = []
  const matches: EvidenceMatch[] = []
  const term = query.trim().toLowerCase()
  const includes = (s: string) => s.toLowerCase().includes(term)
  const candidates = new Set(index.ids)
  for (const doc of Object.values(documents)) {
    if (includes(doc.title)) candidates.add(doc.id)
  }
  const stored = Map.groupBy(entries, h => h.referenceId)
  const linked = new Map<string, typeof notes>()
  for (const note of notes) {
    for (const id of new Set(note.highlights.map(h => h.referenceId))) {
      if (!linked.has(id)) linked.set(id, [])
      linked.get(id)!.push(note)
    }
  }
  for (const h of [...entries, ...notes.flatMap(note => note.highlights)]) {
    if (includes(h.exact) || ('annotation' in h && includes(h.annotation))) candidates.add(h.referenceId)
  }
  let incomplete = !index.ok
  let more = index.more ?? false
  for (const id of candidates) {
    const doc = documents[id]
    if (!doc?.markdownPath) continue
    const { title, sourceSha256 } = doc
    const base = { referenceId: id, title, sourceSha256 }
    if (!stored.has(id) && !linked.has(id) && (!term || matches.length >= 100)) {
      if (term) more = true
      works.push({ ...base, saved: false })
      continue
    }
    let source: EvidenceSource
    try { source = await readSource(doc) } catch { incomplete = true; continue }
    const workMatch = includes(title) || includes(source.work.author ?? '')
    const headerEnd = doc.sourceFormat === 'markdown' ?
      /^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(source.pages[0].text)?.[0].length ?? 0 : 0
    const { highlights } = readingHighlights(id, sourceSha256, source.pages, stored.get(id) ?? [], linked.get(id) ?? [])
    const byPage = Map.groupBy(highlights, h => h.page)
    const marked = new Set(highlights.map(passageKey))
    const unpaged = isUnpagedSource(doc.method)
    works.push({ ...base, saved: false })
    let count = 0
    for (const page of source.pages) {
      const onPage = byPage.get(page.number) ?? []
      if (!onPage.length && (!term || count >= 12 || matches.length >= 100)) continue
      const blocks = textBlocks(page, unpaged)
      for (const h of onPage) {
        if (!(workMatch || includes(h.exact) || includes(h.annotation))) continue
        saved.push({ ...base, saved: true, location: passageLocation(blocks, h.start),
          passage: { page: h.page, start: h.start, exact: h.exact } })
      }
      if (!term || count >= 12) continue
      for (const block of blocks) {
        if (block.heading || block.start < headerEnd || (!workMatch && !includes(block.text))) continue
        for (const sentence of sentences.segment(block.text)) {
          const exact = sentence.segment.trim()
          if (!exact || (!workMatch && !includes(exact))) continue
          const start = block.start + sentence.index + sentence.segment.length - sentence.segment.trimStart().length
          const passage = { page: page.number, start, exact }
          if (marked.has(passageKey(passage))) continue
          if (count >= 12 || matches.length >= 100) { more = true; break }
          matches.push({ ...base, saved: false, location: block.location, passage })
          count++
        }
        if (count >= 12 || matches.length >= 100) { more = true; break }
      }
    }
  }
  return { matches: [...saved, ...matches, ...works], incomplete, more, ...(problem && { highlightProblem: problem }) }
}
