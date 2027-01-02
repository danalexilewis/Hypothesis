import { z } from 'zod'
import { passageSchema } from './core/notes'
import { citationsSchema } from './core/citation-types'
import type { ContractDef } from '@eddy-works/never-rest/contract'

const finding = z.object({
  rule: z.string(),
  detail: z.string(),
})

const toolchain = z.object({
  pdftotext: z.string().nullable(),
  pdfinfo: z.string().nullable(),
  qmd: z.string().nullable(),
  recognizers: z.string(),
})

export const receiptSchema = z.object({
  at: z.string(),
  pdfPath: z.string(),
  id: z.string().nullable(),
  sha256: z.string().nullable(),
  pages: z.number().nullable(),
  title: z.string().nullable(),
  imagePages: z.array(z.number()).optional(),
  decision: z.enum(['study', 'scan', 'refused', 'unchanged', 'error']),
  findings: z.array(finding),
  toolchain,
  detail: z.string(),
})

const hitSchema = z.object({
  title: z.string(),
  href: z.string(),
  snippet: z.string(),
  score: z.number(),
  collection: z.string(),
  file: z.string(),
  page: z.number().nullable(),
})

const indexSchema = z.object({
  lastIndexedAt: z.string().nullable(),
  documents: z.number(),
  ok: z.boolean(),
  reason: z.string().nullable(),
  detail: z.string().nullable(),
  rebuilt: z.boolean(),
})

const quoteSchema = z.object({
  id: z.string(),
  referenceId: z.string(),
  page: z.number(),
  exact: z.string(),
  prefix: z.string(),
  suffix: z.string(),
})

const appendixSchema = z.object({
  referenceId: z.string(),
  title: z.string(),
  sha256: z.string().nullable(),
  pdf: z.string().nullable(),
  consulted: z.boolean(),
  quoted: z.array(z.object({ id: z.string(), page: z.number(), exact: z.string() })),
})

const weekday = z.enum(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'])

const watchFeed = z.object({
  id: z.string(),
  kind: z.literal('feed'),
  url: z.string(),
  allow: z.array(z.string()),
  withinDays: z.number(),
  titleIncludes: z.array(z.string()),
  enabled: z.boolean(),
})

const watchPubmed = z.object({
  id: z.string(),
  kind: z.literal('pubmed'),
  query: z.string(),
  retmax: z.number(),
  reldate: z.number(),
  enabled: z.boolean(),
})

const watchEuropePmc = z.object({
  id: z.string(),
  kind: z.literal('europepmc'),
  query: z.string(),
  retmax: z.number(),
  enabled: z.boolean(),
})

const watchRegistry = z.object({
  schedule: z.object({
    weekday,
    time: z.string(),
    timezone: z.string(),
  }),
  searches: z.array(z.discriminatedUnion('kind', [watchFeed, watchPubmed, watchEuropePmc])),
})

const watchReport = z.object({
  id: z.string(),
  kind: z.enum(['feed', 'pubmed', 'europepmc']),
  ok: z.boolean(),
  error: z.string().nullable(),
  staged: z.number(),
  undated: z.number(),
  outsideWindow: z.number(),
  titleSkipped: z.number(),
})

const graphNode = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(['reference', 'note', 'handbook', 'project', 'citation']),
  href: z.string().nullable(),
})

const graphEdge = z.object({
  from: z.string(),
  to: z.string(),
  kind: z.string(),
  origin: z.enum(['extracted', 'manual', 'quote']),
})

const workSchema = z.object({
  id: z.string(),
  title: z.string(),
  doi: z.string().nullable(),
  pmid: z.string().nullable(),
  articleLink: z.string().nullable(),
  originalUrl: z.string().nullable(),
  referenceIds: z.array(z.string()),
  cites: z.number(),
  citedBy: z.number(),
})

const linkPage = z.object({
  total: z.number(),
  more: z.boolean(),
  items: z.array(
    z.object({
      work: workSchema,
      matched: z.boolean(),
      label: z.string(),
      entry: z.string(),
      page: z.number(),
      citedIn: z.string(),
      mentions: z.array(z.object({ page: z.number(), marker: z.string(), passage: z.string().nullable() })),
    }),
  ),
})

const wholeNumber = z.string().regex(/^\d{1,6}$/)

export const contract = {
  status: {
    method: 'GET',
    path: '/status',
    output: z.object({
      references: z.number(),
      projects: z.number(),
      failures: z.number(),
      lastIndexedAt: z.string().nullable(),
      indexOk: z.boolean(),
      indexDetail: z.string().nullable(),
      qmdCli: z.string(),
    }),
    errors: {},
  },
  search: {
    method: 'GET',
    path: '/search',
    query: z.object({
      q: z.string().trim().min(1),
      limit: z.string().optional(),
      collection: z.enum(['references', 'notes', 'handbook']).optional(),
      offset: z.string().regex(/^\d{1,2}$/).optional(),
    }),
    output: z.object({
      query: z.string(),
      engine: z.literal('qmd'),
      hits: z.array(hitSchema),
      more: z.boolean(),
      index: indexSchema,
    }),
    errors: { search_unavailable: 503 },
  },
  ingest: {
    method: 'POST',
    path: '/ingest',
    body: z.object({ path: z.string().min(1) }),
    output: z.object({ receipts: z.array(receiptSchema) }),
    errors: { ingest_failed: 400 },
  },
  receipts: {
    method: 'GET',
    path: '/receipts',
    output: z.object({ receipts: z.array(receiptSchema) }),
    errors: {},
  },
  repair: {
    method: 'POST',
    path: '/repair',
    output: z.object({ receipts: z.array(receiptSchema) }),
    errors: { repair_failed: 503 },
  },
  reindex: {
    method: 'POST',
    path: '/reindex',
    output: indexSchema,
    errors: { index_failed: 503 },
  },
  graph: {
    method: 'GET',
    path: '/graph',
    output: z.object({ nodes: z.array(graphNode), edges: z.array(graphEdge) }),
    errors: {},
  },
  createProject: {
    method: 'POST',
    path: '/projects',
    body: z.object({ title: z.string().min(1) }),
    output: z.object({ slug: z.string(), title: z.string() }),
    success: 201,
    errors: { conflict: 409, invalid: 400 },
  },
  saveHit: {
    method: 'POST',
    path: '/hits',
    body: z.object({
      project: z.string().min(1),
      referenceId: z.string().min(1),
      title: z.string(),
      snippet: z.string(),
      page: z.number().nullable(),
    }),
    output: z.object({ project: z.string(), referenceId: z.string() }),
    errors: { not_found: 404 },
  },
  saveQuote: {
    method: 'POST',
    path: '/quotes',
    body: z.object({
      project: z.string().min(1),
      referenceId: z.string().min(1),
      page: z.number().int().positive(),
      exact: z.string().min(1),
    }),
    output: quoteSchema,
    success: 201,
    errors: { not_found: 404, mismatch: 400 },
  },
  project: {
    method: 'GET',
    path: '/project',
    query: z.object({ slug: z.string().min(1) }),
    output: z.object({
      slug: z.string(),
      title: z.string(),
      body: z.string(),
      quotes: z.array(quoteSchema),
      appendix: z.array(appendixSchema),
    }),
    errors: { not_found: 404 },
  },
  projects: {
    method: 'GET',
    path: '/projects',
    output: z.object({ projects: z.array(z.object({ slug: z.string(), title: z.string() })) }),
    errors: {},
  },
  reference: {
    method: 'GET',
    path: '/reference',
    query: z.object({ id: z.string().min(1) }),
    output: z.object({
      id: z.string(),
      title: z.string(),
      markdown: z.string(),
      sha256: z.string(),
      pdf: z.string(),
      version: z.number(),
    }),
    errors: { not_found: 404 },
  },
  referenceSearch: {
    method: 'GET',
    path: '/reference-graph',
    query: z.object({
      q: z.string().max(1000).optional(),
      missing: z.enum(['true', 'false']).optional(),
      offset: wholeNumber.optional(),
      limit: wholeNumber.optional(),
    }),
    output: z.object({ works: z.array(workSchema), total: z.number(), more: z.boolean(), skipped: z.number() }),
    errors: {},
  },
  referenceLinks: {
    method: 'GET',
    path: '/reference-graph/links',
    query: z.object({ id: z.string().min(1), offset: wholeNumber.optional(), limit: wholeNumber.optional() }),
    output: z.object({ work: workSchema, cites: linkPage, citedBy: linkPage }),
    errors: { not_found: 404 },
  },
  createNote: {
    method: 'POST',
    path: '/notes',
    body: z.object({
      title: z.string(),
      body: z.string(),
      addTo: z.object({ id: z.string(), revision: z.string() }).optional(),
      highlight: passageSchema.optional(),
      citations: citationsSchema.optional(),
      edit: z.object({ id: z.string(), revision: z.string() }).optional(),
    }),
    output: z.object({ id: z.string(), title: z.string() }),
    success: 201,
    errors: { conflict: 409 },
  },
  watches: {
    method: 'GET',
    path: '/watches',
    output: watchRegistry,
    errors: { invalid: 400 },
  },
  saveWatches: {
    method: 'POST',
    path: '/watches',
    body: watchRegistry,
    output: watchRegistry,
    errors: { invalid: 400 },
  },
  runWatches: {
    method: 'POST',
    path: '/watches/run',
    output: z.object({
      stamp: z.string(),
      startedAt: z.string(),
      finishedAt: z.string(),
      searches: z.array(watchReport),
    }),
    errors: { watch_failed: 500 },
  },
} as const satisfies ContractDef

export const readContract = {
  status: contract.status,
  search: contract.search,
  graph: contract.graph,
  project: contract.project,
  projects: contract.projects,
  reference: contract.reference,
  referenceSearch: contract.referenceSearch,
  referenceLinks: contract.referenceLinks,
} as const satisfies ContractDef
