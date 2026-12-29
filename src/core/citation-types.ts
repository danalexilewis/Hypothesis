import { z } from 'zod'
import type { Page, Selection } from './reading'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const field = z.string().max(1000).regex(/^[^\r\n\x00-\x1f\x7f]*$/)
export function webLink(value: string) {
  if (!/^https?:\/\/[^\s<>\\]+$/i.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password
  } catch { return false }
}

export const workSchema = z.object({
  sourceSha256: digest,
  title: field.min(1),
  author: field.optional(),
  year: z.string().regex(/^\d{4}$/).optional(),
  url: z.string().max(2048).refine(webLink).optional(),
  unavailable: z.boolean().optional(),
  unverified: z.boolean().optional(),
})
export const targetSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,64}$/),
  sourceSha256: digest,
  range: z.object({
    page: z.number().int().positive().optional(),
    start: z.number().int().nonnegative(),
    length: z.number().int().positive(),
    sha256: digest,
  }).optional(),
})
export const citationsSchema = z.object({
  version: z.literal(1),
  style: z.enum(['author-year', 'numbered']),
  works: z.array(workSchema).max(10_000),
  targets: z.array(targetSchema).max(50_000),
}).refine(data => {
  const sources = new Set(data.works.map(work => work.sourceSha256))
  return sources.size === data.works.length &&
    new Set(data.targets.map(target => target.id)).size === data.targets.length &&
    data.targets.every(target => sources.has(target.sourceSha256))
}, 'Each citation must have one work and an unambiguous destination.')

export type Work = z.infer<typeof workSchema>
export type CitationTarget = z.infer<typeof targetSchema>
export type Citations = z.infer<typeof citationsSchema>
export type EvidenceSource = { referenceId: string; work: Work; method: string; pages: Page[] }
export type EvidencePreview = { source: EvidenceSource; passage?: Selection }
export type EvidenceMatch = {
  referenceId: string
  title: string
  sourceSha256: string
  saved: boolean
  location?: string
  passage?: Selection
}
export type EvidenceResults = { matches: EvidenceMatch[]; incomplete: boolean; more: boolean; highlightProblem?: string }
export type ChosenEvidence = { work: Work; target: CitationTarget }
