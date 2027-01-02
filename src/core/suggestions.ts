import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { readJson, sha256, writeJson } from './paths'
import { readReferenceGraph } from './reference-graph'
import { emptyStamp, ingestionDir, stampName } from './watch'

// Every staged URL, including those already rejected or added.
export async function stagedKeys(root: string): Promise<Set<string>> {
  const keys = new Set<string>()
  const runs = await readdir(ingestionDir(root), { withFileTypes: true }).catch(() => [])
  for (const run of runs) {
    if (!run.isDirectory()) continue
    const folder = path.join(ingestionDir(root), run.name)
    for (const search of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
      if (!search.isDirectory()) continue
      try {
        const { items } = JSON.parse(await readFile(path.join(folder, search.name, 'items.json'), 'utf8'))
        for (const item of items) if (typeof item?.url === 'string') keys.add(sha256(item.url))
      } catch { /* An unfinished run has nothing to compare. */ }
    }
  }
  const { decisions } = await readJson<{ decisions: Record<string, unknown> }>(
    path.join(ingestionDir(root), 'review.json'), { decisions: {} })
  for (const key of Object.keys(decisions)) keys.add(key)
  return keys
}

export async function heldIdentifiers(root: string): Promise<Set<string | undefined>> {
  const { works } = await readReferenceGraph(root)
  return new Set(works.filter((work) => work.sourceIds.length).flatMap((work) => [work.doi, work.pmid]))
}

// Adds a run of findings. Hold the library lock.
export async function stageFindings(root: string, kind: 'link', items: object[], now = new Date()) {
  const at = now.toISOString()
  const folder = await emptyStamp(ingestionDir(root), stampName(now))
  const report = { id: kind, kind, ok: true, error: null, staged: items.length, undated: 0, outsideWindow: 0, titleSkipped: 0 }
  await writeJson(path.join(folder, kind, 'items.json'), { ...report, items })
  // Written last: a run without this file is ignored. latest.json still names the last search.
  await writeJson(path.join(folder, 'run.json'), { startedAt: at, finishedAt: at, searches: [report] })
}
