import type { ManifestDocument } from './types'

export function referenceTree(documents: Record<string, ManifestDocument>) {
  const papers = Object.values(documents).sort((a, b) => a.title.localeCompare(b.title))
  const tree = {
    name: 'Sources',
    children: [
      { type: 'page', name: 'All sources', url: '/references' },
      ...papers.map((paper) => ({ type: 'page' as const, name: paper.title, url: '/references/' + paper.id })),
    ],
  }
  return { papers, tree }
}
