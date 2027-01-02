import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { withLibraryMutation } from './library-mutation'
import { libraryDir, readJson, sha256, writeJson } from './paths'
import type { ReferenceWork } from './reference-graph'
import { resolvedWorks } from './reference-trails'
import { checkOriginal } from './source-integrity'
import { loadManifest } from './store'
import type { ManifestDocument } from './types'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const decision = z.discriminatedUnion('state', [
  z.object({ state: z.enum(['unchecked', 'later']) }),
  z.object({ state: z.literal('checked'), sourceSha256: digest, stamp: digest }),
])
const record = z.object({
  questionId: digest,
  workId: z.string(),
  updatedAt: z.string(),
  revision: z.string(),
  current: decision,
  previous: decision.optional(),
})
const saved = z.object({ version: z.literal(1), reviews: z.array(record) })
const request = z.strictObject({
  question: z.string(),
  workId: z.string().min(1),
  revision: digest,
  action: z.enum(['unchecked', 'later', 'checked', 'undo']),
  sourceSha256: digest.optional(),
})
type Decision = z.infer<typeof decision>
type SavedReview = z.infer<typeof record>
export type Review = {
  state: Decision['state']
  changed?: boolean
  revision: string
  canUndo: boolean
}

const location = (root: string) => path.join(libraryDir(root), 'reference-reviews.json')
const questionId = (question: string) => sha256(question.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase())

async function load(root: string) {
  return saved.parse(await readJson(location(root), { version: 1, reviews: [] })).reviews
}

// A PMID-only work can acquire a canonical DOI after approval. Use only
// confirmed graph aliases, giving any explicit canonical decision priority.
function lookup(reviews: SavedReview[], key: string) {
  const byWork = new Map(reviews.filter((item) => item.questionId === key).map((item) => [item.workId, item]))
  return (work: ReferenceWork) => byWork.get(work.id) ?? (work.pmid ? byWork.get('pmid:' + work.pmid) : undefined)
}

// Avoid re-reading every checked PDF during search. Reverify bytes if its
// filesystem identity or timestamps no longer match the verified original.
async function stamp(doc: ManifestDocument) {
  const file = doc.method === 'local-text' ? doc.sourcePath : doc.pdfPath
  if (!file) throw Error('Missing original')
  const info = await stat(file)
  return sha256(JSON.stringify([file, info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs]))
}

async function verify(root: string, doc: ManifestDocument) {
  const before = await stamp(doc)
  await checkOriginal(root, doc)
  if (before !== (await stamp(doc))) throw Error('Original changed')
  return before
}

async function present(
  root: string,
  key: string,
  work: ReferenceWork,
  doc: ManifestDocument | undefined,
  item?: SavedReview,
): Promise<Review> {
  const current = item?.current
  const review: Review = {
    state: current?.state ?? 'unchecked',
    revision: sha256(JSON.stringify([key, work.id, doc?.sourceSha256, item?.revision])),
    canUndo: !!item?.previous,
  }
  if (current?.state === 'checked') {
    if (doc && current.sourceSha256 === doc.sourceSha256) {
      try {
        if (current.stamp !== (await stamp(doc))) await verify(root, doc)
        return review
      } catch {
        // A deleted or replaced original cannot substantiate an earlier check.
      }
    }
    return { ...review, state: 'unchecked', changed: true }
  }
  return review
}

export async function readReviews(root: string, question: string, works: ReferenceWork[]): Promise<Map<string, Review>> {
  const [reviews, { documents }] = await Promise.all([load(root), loadManifest(root)])
  const key = questionId(question)
  const find = lookup(reviews, key)
  const result = new Map<string, Review>()
  for (const work of works) {
    const doc = work.sourceIds.length ? documents[work.sourceIds[0]] : undefined
    result.set(work.id, await present(root, key, work, doc, find(work)))
  }
  return result
}

export async function changeReview(root: string, input: unknown): Promise<Review> {
  const { question, workId, action, revision, sourceSha256 } = request.parse(input)
  return withLibraryMutation(root, async () => {
    const manifest = await loadManifest(root)
    const works = await resolvedWorks(root)
    const work = works.find((candidate) => candidate.id === workId)
    if (!work) throw Error('Work changed')
    const doc = work.sourceIds.length ? manifest.documents[work.sourceIds[0]] : undefined
    const reviews = await load(root)
    const key = questionId(question)
    const prior = lookup(reviews, key)(work)
    const review = await present(root, key, work, doc, prior)
    if (review.revision !== revision) throw Error('Review changed')

    let current: Decision
    if (action === 'undo') {
      if (!prior?.previous) throw Error('Nothing to undo')
      current = prior.previous
    } else if (action === 'checked') {
      if (!doc || doc.sourceSha256 !== sourceSha256) throw Error('Source changed')
      current = { state: action, sourceSha256, stamp: await verify(root, doc) }
    } else {
      current = { state: action }
    }
    const next: SavedReview = {
      questionId: key,
      workId,
      revision: randomUUID(),
      updatedAt: new Date().toISOString(),
      current,
      previous: action === 'undo' ? undefined : prior?.current ?? { state: 'unchecked' },
    }
    const rest = reviews.filter((item) => item !== prior)
    const result = await present(root, key, work, doc, next)
    await writeJson(location(root), { version: 1, reviews: [...rest, next] }, 0o600)
    return result
  })
}
