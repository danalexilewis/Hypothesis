import { z } from 'zod'
import { clinicalFindings } from './gate'
import { decodeForGate, normalizeDoi } from './watch'

export interface PaperAuthor {
  given?: string
  family: string
  orcid?: string
}

export interface PaperDetails {
  title?: string
  authors: PaperAuthor[]
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
  published?: string
  doi?: string
  venue?: string
  license?: string
}

const record = z.object({
  title: z.array(z.string()),
  author: z.array(z.object({ name: z.string().optional(), given: z.string().optional(), family: z.string().optional(), ORCID: z.string().optional() })).nullish(),
  'container-title': z.array(z.string()).nullish(),
  published: z.object({ 'date-parts': z.array(z.array(z.number().nullable())) }).nullish(),
  license: z.array(z.object({ URL: z.string() })).nullish(),
})

const plain = (value: string) => value.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
const letters = (value: string) => value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** DOIs printed in the PDF metadata or on its first pages, in order of appearance. */
export function findDois(text: string): string[] {
  // Narrow columns wrap a DOI after its slash or a dot. Try the rejoined form first.
  const joined = text.replace(/(10\.\d{4,9}\/)\s+/g, '$1').replace(/(10\.\d{4,9}\/\S*\.)\s+(?=[a-z]*\d)/g, '$1')
  const found = [...`${joined}\n${text}`.matchAll(/\b10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+/g)].map(([match]) => {
    let doi = match.replace(/[.;:]+$/, '')
    while (doi.endsWith(')') && doi.split('(').length < doi.split(')').length) doi = doi.slice(0, -1)
    return normalizeDoi(doi)
  })
  return [...new Set(found.filter((doi): doi is string => !!doi))]
}

/** The paper's likely own DOIs. Those in a reference list belong to other papers and are not sent. */
export function ownDois(metadata: string, firstPages: string): string[] {
  return findDois(`${metadata}\n${firstPages.split(/\b(?:References|REFERENCES)\b/)[0]}`)
}

function published(parts: (number | null)[] | undefined): string | undefined {
  const [year, month, day] = parts ?? []
  if (!year || !/^\d{4}$/.test(String(year))) return
  return [String(year), ...(month ? [String(month).padStart(2, '0'), ...(day ? [String(day).padStart(2, '0')] : [])] : [])].join('-')
}

function license(urls: { URL: string }[] | null | undefined): string | undefined {
  for (const { URL: url } of urls ?? []) {
    const match = /creativecommons\.org\/(?:licenses\/(by[a-z-]*)\/(\d\.\d)|publicdomain\/zero)/i.exec(url)
    if (match) return match[1] ? `cc-${match[1].toLowerCase()}-${match[2]}` : 'cc0'
  }
}

/**
 * Ask Crossref about the paper's own DOI. Only the DOI is sent. A PDF also prints
 * other people's DOIs, so a record counts only when its title is on the first pages.
 * Returns null when there is no such record or Crossref cannot be reached.
 */
export async function lookupPaper(dois: string[], firstPages: string, fetchImpl: typeof fetch = fetch): Promise<PaperDetails | null> {
  const page = letters(firstPages)
  for (const doi of dois.slice(0, 3)) {
    try {
      const response = await fetchImpl(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8_000),
      })
      if (response.status === 404) continue
      if (!response.ok) return null
      const work = record.parse((await response.json() as { message?: unknown }).message)
      const title = plain(work.title[0] ?? '')
      const key = letters(title)
      // Crossref may prefix a section label the page does not print, as in "New Drug: …".
      const unlabelled = letters(/^(?:\S+ ){0,2}\S+: (.+)$/.exec(title)?.[1] ?? '')
      if (title.length > 1000 || !((key.length >= 12 && page.includes(key)) || (unlabelled.length >= 25 && page.includes(unlabelled)))) continue
      const authors = (work.author ?? []).slice(0, 200).flatMap((author): PaperAuthor[] => {
        const family = plain(author.family ?? author.name ?? '')
        const orcid = /\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.exec(author.ORCID ?? '')?.[0]
        return family ? [{ ...(author.given && { given: plain(author.given) }), family, ...(orcid && { orcid }) }] : []
      })
      const details: PaperDetails = {
        title, authors, doi,
        published: published(work.published?.['date-parts'][0]),
        venue: plain(work['container-title']?.[0] ?? '') || undefined,
        license: license(work.license),
      }
      const words = [title, details.venue ?? '', ...authors.map(author => `${author.given ?? ''} ${author.family}`)]
      if (clinicalFindings(words.map(decodeForGate).join('\n')).length) return null
      return details
    } catch {
      return null
    }
  }
  return null
}
