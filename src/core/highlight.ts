import type { QuoteSelector } from './types'

export interface HighlightResult {
  found: boolean
  before: string
  match: string
  after: string
}

export function locateQuote(pageText: string, selector: QuoteSelector): HighlightResult {
  const index = pageText.indexOf(selector.exact)
  if (index < 0) {
    return { found: false, before: pageText, match: '', after: '' }
  }
  return {
    found: true,
    before: pageText.slice(0, index),
    match: pageText.slice(index, index + selector.exact.length),
    after: pageText.slice(index + selector.exact.length),
  }
}

export function selectorAround(pageText: string, exact: string): QuoteSelector | null {
  const index = pageText.indexOf(exact)
  if (index < 0 || exact.length === 0) return null
  return {
    type: 'TextQuoteSelector',
    exact,
    prefix: pageText.slice(Math.max(0, index - 32), index),
    suffix: pageText.slice(index + exact.length, index + exact.length + 32),
  }
}
