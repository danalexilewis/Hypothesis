import { expect, test } from 'vitest'
import { parseReferences } from './reference-parser'

const parse = (...texts: string[]) => parseReferences(texts.map((text, i) => ({ number: i + 1, text })))

test('finds all 27 desktop smoke markers in separate lines and Poppler paragraphs', () => {
  for (const separator of ['\n\n', ' ']) {
    let count = 0
    for (let i = 1; i <= 10; i++) {
      const lines = [
        'Field observations ' + i,
        'First visits began in the valley [7].',
        'We repeated the timing survey [7].',
      ]
      if (i <= 7) lines.push('The study used the same protocol [7].')
      lines.push('References', '[7] Vale. Timing of alpine flower visits. doi:10.9999/field-study')
      if (i === 10) lines.push('[8] Vale, A. Undated report with no identifier.')
      const text = lines.join(separator)
      const { entries, ownDoi } = parse(text)
      expect(ownDoi).toBeUndefined()
      expect(entries[0].doi).toBe('10.9999/field-study')
      expect(entries[0].mentions).toEqual(
        lines
          .filter((line) => line.endsWith('[7].'))
          .map((line) => ({
            page: 1,
            start: text.indexOf(line) + line.indexOf('[7]'),
            exact: '[7]',
          })),
      )
      if (i === 10) {
        expect(entries[1].doi).toBeUndefined()
        expect(entries[1].mentions).toEqual([])
      }
      count += entries[0].mentions.length
    }
    expect(count).toBe(27)
  }
})

test('keeps page-local UTF-16 offsets for labels, wrapped text, lists and ranges', () => {
  const exact = '[3, 7–9, 7]'
  const page = '🌼 Visit ' + exact + '.\r\n<!-- furniture -->\r\nRunning title [7]'
  const refs = '### REFERENCES\r\n  3. Study\r\nPMID: 123\r\n7) Vale https://doi.org/10.9999/A(B).\r\n[8] More'
  const { entries } = parse('Title', page, refs, '[9] Other\nAppendix A\n[10] Supplement')
  expect(entries.map((e) => e.label)).toEqual(['3', '7', '8', '9'])
  for (const entry of entries) expect(entry.mentions).toEqual([{ page: 2, start: page.indexOf('['), exact }])
  expect(entries[0].span).toEqual({ page: 3, start: refs.indexOf('3.'), exact: '3. Study\r\nPMID: 123' })
  expect(entries[0].pmid).toBe('123')
  expect(entries[1].doi).toBe('10.9999/a(b)')
})

test('excludes self, malformed ranges, note links, furniture and bibliography mentions', () => {
  const { ownDoi, entries } = parse(
    [
      'Title',
      'DOI: 10.9999/SELF',
      '[[7]] [7](note) [9–7] [1-9999] [7-8-9] [7a] [1]',
      'Bibliography',
      '[1] doi:10.9999/self',
      '[7] Vale. See also [7].',
      '<!-- furniture -->',
      '[8] Header doi:10.9999/test',
    ].join('\n'),
  )
  expect(ownDoi).toBe('10.9999/self')
  expect(entries).toHaveLength(1)
  expect(entries[0].mentions).toEqual([])
})

test('does not guess an identity or a marker destination when evidence conflicts', () => {
  const { ownDoi, entries } = parse(
    'doi:10.1234/a\ndoi:10.1234/b\nCited [7].\nReferences\n[7] doi:10.1234/a doi:10.1234/b PMID:123\n[7] Other',
  )
  expect(ownDoi).toBeUndefined()
  expect(entries).toHaveLength(2)
  expect(entries[0].doi).toBeUndefined()
  expect(entries[0].pmid).toBeUndefined()
  expect(entries.flatMap((e) => e.mentions)).toEqual([])
  expect(parse('See references [7] and doi:10.9999/other.\n[7] More').entries).toEqual([])
})

test('ignores repeated running headers in unannotated pages', () => {
  const page = 'Journal [7]\nStudy [ 7 ].'
  const { entries } = parse(page, 'Journal [7]\nReferences\n[7] Other')
  expect(entries[0].mentions).toEqual([{ page: 1, start: page.indexOf('[ 7 ]'), exact: '[ 7 ]' }])
})
