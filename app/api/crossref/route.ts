import { z } from 'zod'
import { eligibleForCrossref, searchCrossref } from '../../../src/core/crossref'
import { clinicalFindings } from '../../../src/core/gate'
import { hypothesisRoot } from '../../../src/core/paths'
import { readTrails } from '../../../src/core/reference-trails'
import { decodeForGate } from '../../../src/core/watch'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const input = z
  .object({
    entry: digest,
    sourceSha256: digest,
    title: z.string().trim().min(1).max(1000),
    author: z.string().trim().max(250).optional(),
    year: z
      .string()
      .trim()
      .regex(/^(?:\d{4})?$/)
      .optional(),
  })
  .strict()

export async function POST(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  if (
    (site && site !== 'same-origin') ||
    request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json'
  )
    return Response.json({ items: [], message: 'Use the local reference page.' }, { status: 403 })

  const body = input.safeParse(await request.json().catch(() => null))
  const invalid = () =>
    Response.json({ items: [], message: 'Check the title, author and four-digit year.' }, { status: 400 })
  if (!body.success) return invalid()
  const { entry, sourceSha256, title, author, year } = body.data
  const fields = [title, author ?? '', year ?? ''].filter(Boolean)
  const query = fields.join(' ')
  if (clinicalFindings(query).length || clinicalFindings(fields.map(decodeForGate).join(' ')).length) return invalid()

  const root = hypothesisRoot()
  const current = await readTrails(root).catch(() => undefined)
  if (
    !current?.trails.some((trail) =>
      trail.entries.some((ref) => ref.id === entry && ref.sourceSha256 === sourceSha256 && eligibleForCrossref(ref)),
    )
  )
    return Response.json({ items: [], message: 'Reference changed. Reload and check the citation.' }, { status: 409 })

  return Response.json(await searchCrossref({ root, entry, sourceSha256 }, query))
}
