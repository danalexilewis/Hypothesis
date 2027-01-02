import { visibleText } from '../core/links'
import { railError } from '@eddy-works/never-rest'
import type { LocalHandlers } from '@eddy-works/never-rest/local'
import { err, ok } from 'neverthrow'
import type { contract } from '../contract'
import { ensureIndex, reindex } from '../core/library'
import { fingerprintContent, listProjectSlugs, loadFailures, loadIndexStatus, loadManifest } from '../core/store'
import { readNote } from '../core/notes'
import { qmdAvailable, qmdSearch } from '../core/qmd'
import { existsSync } from 'node:fs'
import path from 'node:path'

type Actions = Pick<LocalHandlers<typeof contract, undefined>, 'status' | 'search' | 'reindex'>

// Restrict the lookup before ranking. A common term in the handbook or a
// large notebook should not displace the source that contains the evidence.
export async function evidenceCandidates(root: string, term: string) {
  if (!term) return { ids: [], ok: true }
  try {
    if (await qmdAvailable()) {
      const index = await ensureIndex(root)
      const hits = await qmdSearch(term, 101, 'references')
      const ids = hits.filter(h => h.collection === 'references').map(h => h.href.slice('/references/'.length))
      return { ids: ids.slice(0, 100), ok: index.status.ok, more: ids.length > 100 }
    }
  } catch {
    // The reader can still check exact saved passages and search titles.
  }
  return { ids: [], ok: false }
}

export function qmdService(root: string) {
  const actions: Actions = {
    status: async () => {
      const manifest = await loadManifest(root)
      const failures = await loadFailures(root)
      const projects = await listProjectSlugs(root)
      const index = await loadIndexStatus(root)
      const state = process.env.HYPOTHESIS_STATE_DIR
      const filesReady = !!state && existsSync(path.join(state, 'cache/qmd/hypothesis.sqlite')) &&
        existsSync(path.join(state, 'config/hypothesis.yml'))
      const fresh = index.ok && index.fingerprint === await fingerprintContent(root) && filesReady && await qmdAvailable()
      return ok({
        references: Object.keys(manifest.documents).length,
        projects: projects.length,
        failures: failures.length,
        lastIndexedAt: index.lastIndexedAt,
        indexOk: fresh,
        indexDetail: fresh ? index.detail : (index.detail ?? (state ? 'Index is missing, stale or unavailable. Run hypothesis index.' : 'Index health cannot be confirmed in this environment. Run hypothesis doctor.')),
        qmdCli: 'qmd --index hypothesis search "<query>" --json',
      })
    },
    search: async ({ query }) => {
      const offset = Number(query.offset ?? 0)
      const limit = Math.min(20, 100 - offset, Math.max(1, Math.floor(Number(query.limit) || 8)))
      const end = offset + limit
      if (!(await qmdAvailable())) {
        return err(
          railError('search_unavailable', 'qmd is not installed, so the library cannot be searched.', {
            nextStep: 'Install qmd and run hypothesis index. The markdown is already on disk.',
          }),
        )
      }
      try {
        const index = await ensureIndex(root)
        // QMD ranks within the collection. Request one extra hit for pagination.
        const ranked = await qmdSearch(query.q, Math.min(end + 1, 100), query.collection)
        const matches = ranked.slice(offset, end)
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
          more: ranked.length > end,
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
