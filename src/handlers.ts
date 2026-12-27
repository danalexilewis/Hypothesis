import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import { pageText } from './core/document'
import { parseFrontmatter } from './core/frontmatter'
import { ensureIndex, ingestPath, reindex } from './core/library'
import { notesDir, projectsDir, writeText } from './core/paths'
import { projectSlug, saveHit, saveQuote, createProject, appendix } from './core/projects'
import { qmdAvailable, qmdSearch } from './core/qmd'
import {
  buildGraph,
  listProjectSlugs,
  loadFailures,
  loadManifest,
  loadReceipts,
  readProjectFile,
} from './core/store'
import type { contract } from './contract'
import { repairFailures } from './repair'

type LewisHandlers = LocalHandlers<typeof contract, undefined>

export function createHandlers(root: string): LewisHandlers {
  return {
    status: async () => {
      const manifest = await loadManifest(root)
      const failures = await loadFailures(root)
      const projects = await listProjectSlugs(root)
      const index = await ensureIndex(root)
      return ok({
        references: Object.keys(manifest.documents).length,
        projects: projects.length,
        failures: failures.length,
        lastIndexedAt: index.status.lastIndexedAt,
        indexOk: index.status.ok,
        indexDetail: index.status.detail,
        qmdCli: 'qmd --index lewis search "<query>" --json',
      })
    },
    search: async ({ query }) => {
      const limit = Math.min(20, Math.max(1, Number(query.limit ?? '8') || 8))
      if (!(await qmdAvailable())) {
        return err(
          railError('search_unavailable', 'qmd is not installed, so the library cannot be searched.', {
            nextStep: 'Install qmd and run lewis index. The markdown is already on disk.',
          }),
        )
      }
      try {
        const index = await ensureIndex(root)
        const hits = await qmdSearch(query.q, limit)
        return ok({
          query: query.q,
          engine: 'qmd' as const,
          hits,
          index: {
            lastIndexedAt: index.status.lastIndexedAt,
            documents: index.status.documents,
            ok: index.status.ok,
            reason: index.status.reason,
            detail: index.status.detail,
            rebuilt: index.rebuilt,
          },
        })
      } catch (error) {
        return err(
          railError('search_unavailable', error instanceof Error ? error.message : String(error), {
            nextStep: 'Run lewis index and read the detail it prints.',
          }),
        )
      }
    },
    ingest: async ({ body }) => {
      try {
        const receipts = await ingestPath(root, body.path)
        return ok({ receipts })
      } catch (error) {
        return err(railError('ingest_failed', error instanceof Error ? error.message : String(error)))
      }
    },
    receipts: async () => ok({ receipts: await loadReceipts(root) }),
    repair: async () => {
      try {
        const receipts = await repairFailures(root, new Date().toISOString())
        if (receipts.some((receipt) => receipt.decision === 'study')) await reindex(root, 'import')
        return ok({ receipts })
      } catch (error) {
        return err(railError('repair_failed', error instanceof Error ? error.message : String(error)))
      }
    },
    reindex: async () => {
      const status = await reindex(root, 'manual')
      if (!status.ok) return err(railError('index_failed', status.detail ?? 'Index failed.'))
      return ok({
        lastIndexedAt: status.lastIndexedAt,
        documents: status.documents,
        ok: status.ok,
        reason: status.reason,
        detail: status.detail,
        rebuilt: true,
      })
    },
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
