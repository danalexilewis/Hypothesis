import { describe, expect, it } from 'vitest'
import { referenceTree } from './reference-tree'
import type { ManifestDocument } from './types'

const paper = (id: string, title: string): ManifestDocument => ({
  id, title, pdfPath: '', sourceSha256: '', version: 1, method: 'text', markdownPath: '', updatedAt: '2026-01-01',
})

describe('reference navigation', () => {
  it('keeps the index available for an empty library', () => {
    const { papers, tree } = referenceTree({})
    expect(papers).toEqual([])
    expect(tree.children).toEqual([{ type: 'page', name: 'All sources', url: '/references' }])
  })

  it('lists every imported paper alphabetically and links nested IDs to their readers', () => {
    const { papers, tree } = referenceTree({ b: paper('group/b', 'Beta'), a: paper('a', 'Alpha') })
    expect(papers.map((item) => item.title)).toEqual(['Alpha', 'Beta'])
    expect(tree.children.slice(1)).toEqual([
      { type: 'page', name: 'Alpha', url: '/references/a' },
      { type: 'page', name: 'Beta', url: '/references/group/b' },
    ])
  })
})
