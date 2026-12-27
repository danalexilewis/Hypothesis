import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { selectorAround } from './highlight'
import { projectsDir, readJson, writeJson } from './paths'
import { readProjectFile } from './store'
import type { ProjectFile, QuoteRecord, SavedHit } from './types'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function projectSlug(title: string): string {
  const slug = title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  if (!SLUG.test(slug)) throw new Error('Give the project a name with at least one letter or number.')
  return slug
}

export async function createProject(root: string, title: string): Promise<{ slug: string; title: string }> {
  const slug = projectSlug(title)
  const directory = path.join(projectsDir(root), slug)
  await mkdir(directory, { recursive: true })
  const document = path.join(directory, 'project.mdx')
  const existing = await readJson<ProjectFile | null>(path.join(directory, 'quotes.json'), null)
  if (!existing) {
    await writeFile(
      document,
      `---\ntitle: ${yamlString(title)}\n---\n\nWrite the document here. Cite a saved quote with a Cite tag and its id.\n`,
    )
    await writeJson(path.join(directory, 'quotes.json'), { quotes: [], hits: [] } satisfies ProjectFile)
  }
  return { slug, title }
}

export async function saveHit(
  root: string,
  slug: string,
  hit: Omit<SavedHit, 'at'> & { at?: string },
): Promise<ProjectFile> {
  const file = await readProjectFile(root, slug)
  const at = hit.at ?? new Date().toISOString()
  const without = file.hits.filter((item) => item.referenceId !== hit.referenceId)
  without.push({ referenceId: hit.referenceId, title: hit.title, snippet: hit.snippet, page: hit.page, at })
  const next = { ...file, hits: without }
  await writeJson(path.join(projectsDir(root), slug, 'quotes.json'), next)
  return next
}

export async function saveQuote(
  root: string,
  slug: string,
  input: {
    referenceId: string
    page: number
    pageText: string
    exact: string
    sourceSha256: string
    contentSha256: string
    now: string
  },
): Promise<QuoteRecord> {
  const selector = selectorAround(input.pageText, input.exact)
  if (!selector) {
    throw new Error('That selection is not in the page text, so it was not saved.')
  }
  const file = await readProjectFile(root, slug)
  const id = `q_${input.now.replace(/\W/g, '').slice(-8)}_${file.quotes.length + 1}`
  const quote: QuoteRecord = {
    id,
    referenceId: input.referenceId,
    page: input.page,
    selector,
    sourceSha256: input.sourceSha256,
    contentSha256: input.contentSha256,
  }
  file.quotes.push(quote)
  if (!file.hits.some((hit) => hit.referenceId === input.referenceId)) {
    file.hits.push({
      referenceId: input.referenceId,
      title: input.referenceId,
      snippet: input.exact,
      page: input.page,
      at: input.now,
    })
  }
  await writeJson(path.join(projectsDir(root), slug, 'quotes.json'), file)
  return quote
}

export interface AppendixEntry {
  referenceId: string
  title: string
  sha256: string | null
  pdf: string | null
  quoted: { id: string; page: number; exact: string }[]
  consulted: boolean
}

export function appendix(file: ProjectFile, references: Map<string, { title: string; sha256: string; pdf: string }>): AppendixEntry[] {
  const ids = new Set<string>([...file.hits.map((hit) => hit.referenceId), ...file.quotes.map((quote) => quote.referenceId)])
  return [...ids].sort().map((referenceId) => {
    const reference = references.get(referenceId)
    const quoted = file.quotes
      .filter((quote) => quote.referenceId === referenceId)
      .map((quote) => ({ id: quote.id, page: quote.page, exact: quote.selector.exact }))
    return {
      referenceId,
      title: reference?.title ?? file.hits.find((hit) => hit.referenceId === referenceId)?.title ?? referenceId,
      sha256: reference?.sha256 ?? null,
      pdf: reference?.pdf ?? null,
      quoted,
      consulted: quoted.length === 0,
    }
  })
}

function yamlString(value: string): string {
  return JSON.stringify(value)
}
