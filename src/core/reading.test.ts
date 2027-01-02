import { describe, expect, it } from 'vitest'
import { editText, documentText, insertQuote, sourceLink } from '../../components/citations'
import { matchPassage, resolvePassage, resultSnippet, resultUrl, searchParamsFor, studyPages } from '../../components/passages'

describe('research workflow', () => {
  const body =
    '> Provenance: abc\n\n## Page 1\n\n### Curves\n\n## Page 2\n\nThe curves meet.\n\n## Page 10\n\nTwo curves.'
  const quote = { id: 'q_2', referenceId: 'set/curves', page: 2, exact: 'The curves meet.' }

  it('prefers a matching passage to a heading, and respects the matching page hint', () => {
    expect(matchPassage(body, 'Curves', null)).toEqual({ page: 2, snippet: quote.exact, passage: '2-4-6' })
    expect(matchPassage(body, 'curves', 10)?.page).toBe(10)
    expect(matchPassage(body, 'abc', 1)).toBeUndefined()
    expect(studyPages('## Page 1\n\n## Page 10')).toEqual([
      { number: 1, text: '' },
      { number: 10, text: '' },
    ])
  })
  it('opens the verified occurrence on the hinted page and preserves the search window', () => {
    const q = 'alpine plants'
    const source = '## Page 1\nAlpine plants.\n\n## Page 8\n🌲 Plants in alpine habitats.'
    const hit = matchPassage(source, q, 8)!
    expect(hit.snippet).toBe('🌲 Plants in alpine habitats.')
    expect(resolvePassage(studyPages(source), q, hit.passage, false)).toEqual({
      page: 8, start: 3, exact: 'Plants in alpine',
    })
    expect(resolvePassage(studyPages(source.replace('🌲 ', '')), q, hit.passage, false)).toBeUndefined()
    const window = { scope: 'references', offset: 20 }
    expect(searchParamsFor(q, window)).toBe('?q=alpine%20plants&scope=references&offset=20')
    expect(resultUrl({ ...window, ...hit, href: '/references/a', collection: 'references' }, q))
      .toBe('/references/a?q=alpine%20plants&scope=references&offset=20&passage=8-3-16')
  })
  it('skips empty, metadata-only and incomplete keyword matches', () => {
    expect(matchPassage(body, '  ', null)).toBeUndefined()
    expect(matchPassage(body, 'abc curves', null)).toBeUndefined()
    expect(resolvePassage(studyPages(body), 'curves', 'none', false)).toBeUndefined()
  })
  it('hides internal IDs in project results without changing paper text', () => {
    const snippet = 'Text <Cite id="q_1" />'
    expect(resultSnippet({ snippet, collection: 'projects' })).toBe('Text ')
    expect(resultSnippet({ snippet, collection: 'references' })).toBe(snippet)
  })
  it('keeps nested paths and escapes the return query', () => {
    expect(resultUrl({ collection: 'references', page: 2, href: '/references/set/curves' }, 'a & b')).toBe(
      '/references/set/curves?q=a%20%26%20b#page-2',
    )
    expect(sourceLink('review', quote)).toBe('/references/set/curves?quote=q_2&project=review#page-2')
  })
  it('preserves exact punctuation, existing citations and literal bracketed text', () => {
    const saved = 'See [1] and ⟦1⟧. <Cite id="q_2" /> <Cite id="gone" />'
    expect(documentText(editText(saved, [quote]), [quote])).toBe(saved)
    const inserted = insertQuote('A [1] gap.', quote, 1, 6, 9)
    expect(documentText(inserted.text, [quote])).toBe('A [1] “The curves meet.”<Cite id="q_2" />.')
    expect(inserted.text.slice(inserted.cursor)).toBe('.')
  })
})
