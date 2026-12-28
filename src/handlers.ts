import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import { pageText } from './core/document'
import { parseFrontmatter } from './core/frontmatter'
import { reindex } from './core/library'
import { notesDir, projectsDir, writeText } from './core/paths'
import { projectSlug, saveHit, saveQuote, createProject, appendix } from './core/projects'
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
    createProject: async ({ body }) => {
      try {
        const created = await createProject(root, body.title)
        await reindex(root, 'import')
        return ok(created)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return err(railError(message.includes('name') ? 'invalid' : 'conflict', message))
      }
    },
    saveHit: async ({ body }) => {
      const projects = await listProjectSlugs(root)
      if (!projects.includes(body.project)) return err(railError('not_found', 'No project with that name.'))
      await saveHit(root, body.project, body)
      await buildGraph(root)
      return ok({ project: body.project, referenceId: body.referenceId })
    },
    saveQuote: async ({ body }) => {
      const projects = await listProjectSlugs(root)
      if (!projects.includes(body.project)) return err(railError('not_found', 'No project with that name.'))
      const manifest = await loadManifest(root)
      const document = manifest.documents[body.referenceId]
      if (!document) return err(railError('not_found', 'No study with that id.'))
      const parsed = parseFrontmatter(await readFile(document.markdownPath, 'utf8'))
      const text = pageText(parsed?.body ?? '', body.page)
      if (text == null) return err(railError('mismatch', `Page ${body.page} is not in that study.`))
      try {
        const quote = await saveQuote(root, body.project, {
          referenceId: body.referenceId,
          page: body.page,
          pageText: text,
          exact: body.exact,
          sourceSha256: document.sourceSha256,
          contentSha256: contentHash(parsed?.data),
          now: new Date().toISOString(),
        })
        await buildGraph(root)
        return ok({
          id: quote.id,
          referenceId: quote.referenceId,
          page: quote.page,
          exact: quote.selector.exact,
          prefix: quote.selector.prefix,
          suffix: quote.selector.suffix,
        })
      } catch (error) {
        return err(railError('mismatch', error instanceof Error ? error.message : String(error)))
      }
    },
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
      let id: string
      try {
        id = projectSlug(body.title)
      } catch (error) {
        return err(railError('conflict', error instanceof Error ? error.message : String(error)))
      }
      const file = path.join(notesDir(root), `${id}.md`)
      try {
        await readFile(file, 'utf8')
        return err(railError('conflict', 'A note with that name already exists.'))
      } catch {
        // The note is new.
      }
      const markdown = `---\ntitle: ${JSON.stringify(body.title)}\nkind: note\nid: ${id}\n---\n\n${body.body.trim()}\n`
      await writeText(file, markdown)
      await reindex(root, 'import')
      return ok({ id, title: body.title })
    },
  }
}

function contentHash(data: Record<string, unknown> | undefined): string {
  const conversion = data?.conversion
  if (!conversion || typeof conversion !== 'object') return ''
  const hash = (conversion as { content_sha256?: unknown }).content_sha256
  return typeof hash === 'string' ? hash : ''
}

async function readTitle(root: string, slug: string): Promise<string> {
  try {
    const raw = await readFile(path.join(projectsDir(root), slug, 'project.mdx'), 'utf8')
    const title = parseFrontmatter(raw)?.data.title
    return typeof title === 'string' ? title : slug
  } catch {
    return slug
  }
}
