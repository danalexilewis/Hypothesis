import { resolvedWorks } from './reference-trails'
import type { ApprovedCitation } from './frontmatter'
import { getResearchItem } from './research'

// Only copy screened provider identifiers from the local, short-lived lookup.
export function researchCitation(key: unknown, expectedTitle?: string): ApprovedCitation | undefined {
  if (typeof key !== 'string') return
  const item = getResearchItem(key)
  if (!item || (expectedTitle !== undefined && item.title !== expectedTitle)) return
  const { url, doi, pmid, source, publishedAt } = item
  return {
    url,
    ...(doi && { doi }),
    ...(pmid && { pmid }),
    ...(source && { source }),
    ...(publishedAt && { publishedAt }),
  }
}

// Offline approval attaches only identifiers from an existing local bibliography.
// The researcher confirms the file against the displayed citation at preview.
export async function localReferenceCitation(root: string, id: unknown): Promise<ApprovedCitation | undefined> {
  if (typeof id !== 'string') return
  const works = await resolvedWorks(root)
  const work = works.find((item) => item.id === id && !item.sourceIds.length)
  if (!work || (!work.doi && !work.pmid)) return
  const { doi, pmid } = work
  return {
    url: doi
      ? 'https://doi.org/' + encodeURIComponent(doi).replace('%2F', '/')
      : 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/',
    ...(doi && { doi }),
    ...(pmid && { pmid }),
  }
}
