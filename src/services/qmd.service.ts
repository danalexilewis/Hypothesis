import { visibleText } from '../core/links'
import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import type { contract } from '../contract'
import { ensureIndex, reindex } from '../core/library'
import { listProjectSlugs, loadFailures, loadManifest } from '../core/store'
import { readNote } from '../core/notes'
import { qmdAvailable, qmdSearch } from '../core/qmd'

type Actions = Pick<LocalHandlers<typeof contract, undefined>, 'status' | 'search' | 'reindex'>

export function qmdService(root: string) {
  const actions: Actions = {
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
        qmdCli: 'qmd --index hypothesis search "<query>" --json',
      })
    },
    search: async ({ query }) => {
      const limit = Math.min(20, Math.max(1, Number(query.limit ?? '8') || 8))
      if (!(await qmdAvailable())) {
        return err(
          railError('search_unavailable', 'qmd is not installed, so the library cannot be searched.', {
            nextStep: 'Install qmd and run hypothesis index. The markdown is already on disk.',
          }),
        )
      }
      try {
        const index = await ensureIndex(root)
        const matches = await qmdSearch(query.q, limit)
        // qmd may return a filename and YAML instead of the note the reader saved.
        const hits = await Promise.all(
          matches.map(async (hit) => {
            if (hit.collection !== 'notes') return hit
            const note = await readNote(root, hit.href.slice('/notes/'.length))
            if (!note) return hit
            const preview = [...note.highlights.map((h) => h.exact), visibleText(note.body)].filter(Boolean).join(' · ')
            const at = preview.toLowerCase().indexOf(query.q.toLowerCase())
            const start = Math.max(0, at - 90)
            return { ...hit, title: note.title, snippet: preview.slice(start, start + 260) }
          }),
        )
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
            nextStep: 'Run hypothesis index and read the detail it prints.',
          }),
        )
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
  }
  return { id: 'qmd:service', title: 'Library search', actions } as const
}
