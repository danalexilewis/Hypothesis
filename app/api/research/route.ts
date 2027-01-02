import { z } from 'zod'
import { clinicalFindings } from '../../../src/core/gate'
import { research } from '../../../src/core/research'
import { decodeForGate } from '../../../src/core/watch'

const input = z
  .object({
    q: z.string().trim().min(1).max(1000),
    providers: z
      .array(z.enum(['pubmed', 'europepmc']))
      .min(1)
      .max(2),
  })
  .strict()

export async function POST(request: Request) {
  const body = input.safeParse(await request.json().catch(() => null))
  if (!body.success || clinicalFindings(decodeForGate(body.data.q)).length) {
    const message = 'Choose a provider and enter safe search terms (1–1000 characters).'
    return Response.json({ items: [], errors: [message], message }, { status: 400 })
  }
  return Response.json(await research(body.data.q, [...new Set(body.data.providers)]))
}
