import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import { parseFrontmatter } from './core/frontmatter'
import { reindex } from './core/library'
import { projectsDir } from './core/paths'
import { referenceLinks, searchReferences } from './core/reference-search'
import { saveNote } from './core/notes'
import { withLibraryMutation } from './core/library-mutation'
import { appendix } from './core/projects'
import { qmdService } from './services/qmd.service'
import {
  buildGraph,
  listProjectSlugs,
  loadManifest,
  readProjectFile,
} from './core/store'
import type { contract } from './contract'
import { readRegistry, runWatch, writeRegistry } from './core/watch'
import { pdfService } from './services/pdf.service'

type HypothesisHandlers = LocalHandlers<typeof contract, undefined>

export function createHandlers(root: string): HypothesisHandlers {
  return {
    ...pdfService(root).actions,
    ...qmdService(root).actions,
    graph: async () => ok(await buildGraph(root)),
    // Legacy reads remain available; project writes are retired.
    createProject: async () => err(railError('invalid', 'Projects are retired. Create a note instead.')),
    saveHit: async () => err(railError('not_found', 'Projects are retired. Save to a note instead.')),
    saveQuote: async () => err(railError('mismatch', 'Projects are retired. Save quotes to a note instead.')),
    projects: async () => {
      const slugs = await listProjectSlugs(root)
      const projects = await Promise.all(slugs.map(async (slug) => ({ slug, title: await readTitle(root, slug) })))
      return ok({ projects })
    },
    project: async ({ query }) => {
      const slugs = await listProjectSlugs(root)
      if (!slugs.includes(query.slug)) return err(railError('not_found', 'No project with that name.'))
      const title = await readTitle(root, query.slug)
      const raw = await readFile(path.join(projectsDir(root), query.slug, 'project.mdx'), 'utf8')
      const body = parseFrontmatter(raw)?.body ?? raw
      const file = await readProjectFile(root, query.slug)
      const manifest = await loadManifest(root)
      const references = new Map(
        Object.values(manifest.documents).map((document) => [
          document.id,
          { title: document.title, sha256: document.sourceSha256, pdf: document.pdfPath },
        ]),
      )
      return ok({
        slug: query.slug,
        title,
        body,
        quotes: file.quotes.map((quote) => ({
          id: quote.id,
          referenceId: quote.referenceId,
          page: quote.page,
          exact: quote.selector.exact,
          prefix: quote.selector.prefix,
          suffix: quote.selector.suffix,
        })),
        appendix: appendix(file, references),
      })
    },
    reference: async ({ query }) => {
      const manifest = await loadManifest(root)
      const document = manifest.documents[query.id]
      if (!document) return err(railError('not_found', 'No study with that id.'))
      return ok({
        id: document.id,
        title: document.title,
        markdown: await readFile(document.markdownPath, 'utf8'),
        sha256: document.sourceSha256,
        pdf: document.pdfPath,
        version: document.version,
      })
    },
    referenceSearch: async ({ query }) =>
      ok(
        await searchReferences(root, {
          q: query.q,
          missing: query.missing === 'true',
          offset: Number(query.offset ?? 0),
          limit: pageSize(query.limit),
        }),
      ),
    referenceLinks: async ({ query }) => {
      const links = await referenceLinks(root, query.id, Number(query.offset ?? 0), pageSize(query.limit))
      return links ? ok(links) : err(railError('not_found', 'No work with that id in the reference graph.'))
    },
    watches: async () => {
      try {
        return ok(await readRegistry(root))
      } catch (error) {
        return err(railError('invalid', error instanceof Error ? error.message : String(error)))
      }
    },
    saveWatches: async ({ body }) => {
      try {
        return ok(await writeRegistry(root, body))
      } catch (error) {
        return err(railError('invalid', error instanceof Error ? error.message : String(error)))
      }
    },
    runWatches: async () => {
      try {
        const result = await runWatch({ root })
        return ok({
          stamp: result.stamp,
          startedAt: result.startedAt,
          finishedAt: result.finishedAt,
          searches: result.searches,
        })
      } catch (error) {
        return err(railError('watch_failed', error instanceof Error ? error.message : String(error)))
      }
    },
    createNote: async ({ body }) => {
      try {
        const saved = await withLibraryMutation(root, () => saveNote(root, body))
        // The note is durable even when indexing is temporarily unavailable.
        await reindex(root, 'import').catch(() => null)
        return ok(saved)
      } catch (error) {
        return err(railError('conflict', error instanceof Error ? error.message : 'Could not save this note.'))
      }
    },
  }
}

const pageSize = (limit?: string) => Math.min(50, Math.max(1, Number(limit) || 20))

async function readTitle(root: string, slug: string): Promise<string> {
  try {
    const raw = await readFile(path.join(projectsDir(root), slug, 'project.mdx'), 'utf8')
    const title = parseFrontmatter(raw)?.data.title
    return typeof title === 'string' ? title : slug
  } catch {
    return slug
  }
}
