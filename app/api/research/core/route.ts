import { z } from 'zod'
import { clinicalFindings } from '../../../../src/core/gate'

const input = z
  .object({
    doi: z
      .string()
      .max(193)
      .regex(/^10\.\d{4,9}\/[a-z0-9._;()/:+-]{1,180}$/i),
    pmid: z
      .string()
      .regex(/^[1-9]\d{0,11}$/)
      .optional(),
  })
  .strict()
const results = z.object({
  totalHits: z.number().int().nonnegative(),
  results: z.array(z.unknown()),
})
const work = z.object({
  id: z.number().int().positive().safe(),
  doi: z.string().nullish(),
  pubmedId: z.union([z.string(), z.number()]).nullish(),
  downloadUrl: z.string().nullish(),
})

let retryAt = 0
const busy = () => Response.json({ message: 'CORE has reached its request limit. Try again later.' }, { status: 429 })

// Return only canonical CORE links. A work record is not permission to fetch a file.
export async function POST(request: Request) {
  const parsed = input.safeParse(await request.json().catch(() => null))
  if (!parsed.success || clinicalFindings(parsed.data.doi).length)
    return Response.json({ message: 'CORE requires a valid DOI.' }, { status: 400 })
  if (Date.now() < retryAt) return busy()
  const { doi, pmid } = parsed.data
  const url = new URL('https://api.core.ac.uk/v3/search/works/')
  url.searchParams.set('q', 'doi:"' + doi.toLowerCase() + '"')
  url.searchParams.set('limit', '2')
  url.searchParams.set('exclude', 'fullText,abstract,references')
  try {
    const response = await fetch(url.href, {
      headers: { accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      cache: 'no-store',
    })
    if (response.status === 429) {
      const reset = response.headers.get('retry-after') || response.headers.get('x-ratelimit-retry-after') || ''
      const time = /^\d+$/.test(reset) ? Date.now() + Number(reset) * 1000 : Date.parse(reset)
      retryAt = time > Date.now() ? time : Date.now() + 60000
      return busy()
    }
    if (!response.ok || !response.body) throw Error()
    const reader = response.body.getReader()
    const chunks: Buffer[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 1024 * 1024) {
        await reader.cancel()
        throw Error()
      }
      chunks.push(Buffer.from(value))
    }
    const data = results.parse(JSON.parse(Buffer.concat(chunks).toString()))
    if (!data.totalHits && !data.results.length) return Response.json({ message: 'No CORE record found.' })
    if (data.totalHits !== 1 || data.results.length !== 1)
      return Response.json({ message: 'CORE returned multiple records. No copy selected.' })
    const item = work.parse(data.results[0])
    if (item.doi?.toLowerCase() !== doi.toLowerCase() || (pmid && item.pubmedId && String(item.pubmedId) !== pmid))
      return Response.json({ message: 'CORE identifiers did not match this citation.' })
    const output = /^https:\/\/core\.ac\.uk\/download\/(?:pdf\/)?([1-9]\d{0,15})\.pdf$/.exec(item.downloadUrl ?? '')
    return Response.json({
      record: 'https://core.ac.uk/works/' + item.id,
      reader: output ? 'https://core.ac.uk/reader/' + output[1] : undefined,
    })
  } catch {
    return Response.json({ message: 'CORE is unavailable. Try again later.' }, { status: 502 })
  }
}
