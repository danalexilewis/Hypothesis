import { describe, expect, it } from 'vitest'
import { locateQuote } from './highlight'
import {
  missesAgainstTextLayer,
  renderLayout,
  retainTextLayer,
  studyTitle,
  textLayerContains,
  type LayoutDocument,
} from './layout'

const layout = (regions: LayoutDocument['regions']): LayoutDocument => ({
  tool: 'test',
  version: '0',
  title: null,
  regions,
})

describe('renderLayout', () => {
  it('finishes the left column before the right, and parks the footer', () => {
    const pages = renderLayout(
      layout([
        { kind: 'body', page: 1, text: 'Left one. Left two.' },
        { kind: 'body', page: 1, text: 'Right one. Right two.' },
        { kind: 'footer', page: 1, text: 'Clinical Thyroidology June 2013' },
      ]),
      1,
    )
    const body = pages[0].text.split('<!-- furniture -->')[0] ?? ''
    expect(body.indexOf('Left two')).toBeLessThan(body.indexOf('Right one'))
    expect(body).not.toContain('Clinical Thyroidology')
    expect(pages[0].text.indexOf('<!-- furniture -->')).toBeLessThan(pages[0].text.indexOf('Clinical Thyroidology'))
  })

  it('emits a table as cells, not as a sentence', () => {
    const pages = renderLayout(
      layout([
        {
          kind: 'table',
          page: 1,
          text: '',
          rows: [
            ['Year', 'Prevalence'],
            ['1993', '0.51%'],
            ['1996', '2.18%'],
          ],
        },
      ]),
      1,
    )
    expect(pages[0].text).toContain('| 1993 | 0.51% |')
    expect(pages[0].text).toContain('| 1996 | 2.18% |')
    expect(pages[0].text).not.toContain('1993 0.51% 1996')
  })

  it('uses a labelled heading and links a figure without describing it', () => {
    const pages = renderLayout(
      layout([
        { kind: 'heading', page: 2, text: 'Introduction' },
        { kind: 'figure', page: 2, text: 'Figure 1. Schematic of thyroid eye disease.', image: 'figures/p2-1.png' },
      ]),
      2,
    )
    expect(pages[1].text).toContain('### Introduction')
    expect(pages[1].text).toContain('Figure 1. Schematic of thyroid eye disease.')
    expect(pages[1].text).toContain('![](figures/p2-1.png)')
    expect(pages[0].text).toBe('')
  })
})

describe('study titles', () => {
  it('ignores a blank pdfinfo Title that was read as the next field name', () => {
    const title = studyTitle({
      layout: { tool: 'test', version: '0', title: null, regions: [{ kind: 'title', page: 1, text: 'Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex' }] },
      pdfTitle: 'Subject:',
      pages: [],
      fileName: 'paper.pdf',
    })
    expect(title).toBe('Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex')
    expect(title).not.toBe('Subject:')
  })

  it('joins a title block that the layout tool wrapped', () => {
    const title = studyTitle({
      layout: {
        tool: 'test',
        version: '0',
        title: 'Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex',
        regions: [
          {
            kind: 'title',
            page: 1,
            text: 'Data-based Model Identification of the\nHypothalamus-Pituitary-Thyroid Complex',
          },
        ],
      },
      pdfTitle: null,
      pages: [],
      fileName: 'paper.pdf',
    })
    expect(title).toBe('Data-based Model Identification of the Hypothalamus-Pituitary-Thyroid Complex')
  })
})

describe('text layer check', () => {
  it('accepts publisher words in a new order and a joined line-break hyphen', () => {
    const poppler = 'frequency of hyperthy-\nroidism and hypothyroidism are rare. During this interval the prevalence rose.'
    expect(textLayerContains(poppler, 'frequency of hyperthyroidism and hypothyroidism are rare')).toBe(true)
  })

  it('rejects a word the page never contained', () => {
    const poppler = 'Thyroid associated ophthalmopathy is an autoimmune inflammatory disorder.'
    expect(textLayerContains(poppler, 'Thyroid associated ophthalmopathy is an autoimmune inflammatory disorder')).toBe(true)
    expect(textLayerContains(poppler, 'Thyroid associated ophthalmopathy is universally harmless')).toBe(false)
  })

  it('reports a miss and still locates an exact sentence', () => {
    const sentence = 'Thyroid associated ophthalmopathy (TAO) is an autoimmune inflammatory disorder'
    const pages = renderLayout(layout([{ kind: 'body', page: 2, text: sentence }]), 2)
    expect(locateQuote(pages[1].text, { type: 'TextQuoteSelector', exact: sentence, prefix: '', suffix: '' }).found).toBe(true)
    expect(
      locateQuote(pages[1].text, {
        type: 'TextQuoteSelector',
        exact: sentence.replace('autoimmune', 'autimmune'),
        prefix: '',
        suffix: '',
      }).found,
    ).toBe(false)
    const misses = missesAgainstTextLayer(pages, [
      { number: 1, text: '' },
      { number: 2, text: 'unrelated words only' },
    ])
    expect(misses.some((miss) => miss.page === 2)).toBe(true)
  })

  it('drops a fragment that is not in the text layer and keeps the sentence that is', () => {
    const page = [
      'frequency of hyperthyroidism and hypothyroidism are rare',
      '',
      'universally harmless invention',
      '',
      '| Year | Rate |',
      '| --- | --- |',
      '| 1993 | 0.51% |',
      '| 1996 | invented |',
    ].join('\n')
    const poppler = 'frequency of hyperthyroidism and hypothyroidism are rare 1993 0.51% 1996'
    const kept = retainTextLayer(page, poppler)
    expect(kept.text).toContain('frequency of hyperthyroidism and hypothyroidism are rare')
    expect(kept.text).toContain('0.51%')
    expect(kept.text).toContain('1993')
    expect(kept.text).not.toContain('universally')
    expect(kept.text).not.toContain('invented')
    expect(kept.text).not.toContain('Year')
    expect(kept.dropped.length).toBeGreaterThanOrEqual(2)
  })
})
