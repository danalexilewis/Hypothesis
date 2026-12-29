import { z } from 'zod'
import { evidenceCandidates } from '@/src/services/qmd.service'
import { hypothesisRoot } from '@/src/core/paths'
import { ReadingError } from '@/src/core/source-integrity'
import { attachEvidence, findEvidence, inspectEvidence, previewEvidence } from '@/src/core/evidence'
import { targetSchema, workSchema } from '@/src/core/citation-types'
import { passageSchema } from '@/src/core/notes'
import { localJson, noStore as headers } from '@/lib/local-request'

const input = z.union([
  z.object({ action: z.literal('find'), query: z.string().trim().max(1000) }),
  z.object({ action: z.literal('inspect'), work: workSchema, target: targetSchema }),
  z.object({
    action: z.enum(['preview', 'cite']),
    referenceId: z.string().min(1),
    sourceSha256: z.string().length(64),
    passage: passageSchema.pick({ page: true, start: true, exact: true }).optional(),
  }),
])

export async function POST(request: Request) {
  if (!localJson(request)) return Response.json({ message: 'Request refused.' }, { status: 403, headers })
  const root = hypothesisRoot()
  try {
    const body = input.parse(await request.json())
    if (body.action === 'find') {
      const candidates = await evidenceCandidates(root, body.query)
      return Response.json(await findEvidence(root, body.query, candidates), { headers })
    }
    if (body.action === 'inspect')
      return Response.json(await inspectEvidence(root, body.work, body.target), { headers })
    const run = body.action === 'cite' ? attachEvidence : previewEvidence
    return Response.json(await run(root, body.referenceId, body.sourceSha256, body.passage), { headers })
  } catch (error) {
    const message = error instanceof ReadingError ? error.message : 'Could not check the local source. Check the file and try again.'
    return Response.json({ message }, { status: 400, headers })
  }
}
