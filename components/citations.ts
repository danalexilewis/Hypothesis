export type Quote = { id: string; referenceId: string; page: number; exact: string }

export function sourceLink(slug: string, q: Quote) {
  return (
    '/references/' +
    q.referenceId +
    '?quote=' +
    encodeURIComponent(q.id) +
    '&project=' +
    encodeURIComponent(slug) +
    '#page-' +
    q.page
  )
}

// Keep the persisted Cite tags out of the editing surface. Ordinary [1] text
// (including bracketed references in a quoted paper) stays literal.
export function editText(body: string, quotes: Quote[]) {
  return body.replaceAll('⟦', '⟦⟦').replace(/<Cite id="([^"]+)"\s*\/>/g, (tag, id) => {
    const index = quotes.findIndex((q) => q.id === id)
    return index < 0 ? tag : '⟦' + (index + 1) + '⟧'
  })
}
export function documentText(text: string, quotes: Quote[]) {
  return text.replace(/⟦⟦|⟦([1-9]\d*)⟧/g, (token, n) => {
    if (token === '⟦⟦') return '⟦'
    const quote = quotes[Number(n) - 1]
    return quote ? '<Cite id="' + quote.id + '" />' : token
  })
}
export function insertQuote(text: string, quote: Quote, number: number, start: number, end: number) {
  const before = text.slice(0, start)
  const insertion =
    (before && !/\s$/.test(before) ? ' ' : '') + '“' + quote.exact.replaceAll('⟦', '⟦⟦') + '”⟦' + number + '⟧'
  return { text: before + insertion + text.slice(end), cursor: start + insertion.length }
}
