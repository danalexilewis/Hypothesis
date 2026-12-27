import { describe, expect, it } from 'vitest'
import { pageText } from './document'
import { renderLayout, retainTextLayer } from './layout'
import { scorePaper } from './layout-score'
import { parseQmdJson } from './qmd'

describe('conversion and retrieval', () => {
  it('checks fragments even on unlisted papers and later pages', () => {
    const result = scorePaper({
      file: 'new.pdf', title: 'Example', pngPaths: [],
      pages: [{ number: 12, text: 'Original words\n\nAdded words' }],
      poppler: [{ number: 12, text: 'Original words' }],
    })
    expect(result.misses).toEqual([{ page: 12, fragment: 'Added words' }])
  })

  it('verifies a literal vertical bar as part of a table cell', () => {
    const [page] = renderLayout({
      tool: 'test', version: '1', title: null,
      regions: [{ kind: 'table', page: 1, text: '', rows: [['A|B', 'C']] }],
    }, 1)
    expect(retainTextLayer(page.text, 'A|B C')).toEqual({ text: page.text, dropped: [] })
    expect(retainTextLayer(page.text, 'A B C').dropped).toEqual(['A|B'])
  })

  it('never finds a quote on page 10 when asked for an empty page 1', () => {
    const body = '## Page 1\n\n## Page 10\n\nExample'
    expect(pageText(body, 1)).toBe('')
    expect(pageText('## Page 10\n\nExample', 1)).toBeNull()
    expect(pageText(body, 10)).toBe('Example')
  })

  it('keeps the subfolder in qmd reference and project links', () => {
    const hits = parseQmdJson(JSON.stringify([
      { file: 'qmd://references/reviews/thyroid.md' },
      { file: 'qmd://projects/review/project.mdx' },
      { file: 'C:\\content\\references\\nested\\paper.md' },
    ]))
    expect(hits.map(hit => hit.href)).toEqual(['/references/reviews/thyroid', '/projects/review', '/references/nested/paper'])
  })
})
