import { describe, expect, it } from 'vitest'
import { editText, documentText, insertQuote, sourceLink } from '../../components/citations'
import { matchPassage, resultSnippet, resultUrl, studyPages } from '../../components/passages'

describe('research workflow', () => {
  const body =
    '> Provenance: abc\n\n## Page 1\n\n### Curves\n\n## Page 2\n\nThe curves meet.\n\n## Page 10\n\nTwo curves.'
  const quote = { id: 'q_2', referenceId: 'set/curves', page: 2, exact: 'The curves meet.' }

  it('prefers a matching passage to a heading, and respects the matching page hint', () => {
    expect(matchPassage(body, 'Curves', null)).toEqual({ page: 2, snippet: quote.exact })
    expect(matchPassage(body, 'curves', 10)?.page).toBe(10)
    expect(matchPassage(body, 'abc', 1)).toBeUndefined()
    expect(studyPages('## Page 1\n\n## Page 10')).toEqual([
      { number: 1, text: '' },
      { number: 10, text: '' },
    ])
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
