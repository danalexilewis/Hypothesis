import { isUnpagedSource, unpagedSourceText } from '../src/core/source-text'

export function studyPages(body: string, method = '') {
  if (isUnpagedSource(method)) return [{ number: 1, text: unpagedSourceText(body, method) }]
  return body.split(/\n(?=## Page \d+(?:\n|$))/).flatMap((section) => {
    const match = /^## Page (\d+)(?:\n|$)/.exec(section)
    return match ? [{ number: Number(match[1]), text: section.slice(match[0].length).trim() }] : []
  })
}

// qmd sometimes returns a frontmatter match or the paper title as its snippet.
// Prefer a verbatim passage from the body and keep its page with the result.
export function matchPassage(body: string, query: string, hint: number | null, method = '') {
  const pages = studyPages(body, method)
  const needle = query.toLowerCase()
  let fallback: { page: number | null; snippet: string } | undefined
  for (const p of pages) {
    for (const paragraph of p.text.split(/\n\n+/)) {
      const index = paragraph.toLowerCase().indexOf(needle)
      if (index < 0) continue
      const snippet = paragraph.slice(Math.max(0, index - 110), index + query.length + 150)
      const match = { page: isUnpagedSource(method) ? null : p.number, snippet }
      if (!paragraph.startsWith('### ')) {
        if (!hint || p.number === hint) return match
        if (!fallback || fallback.snippet.startsWith('### ')) fallback = match
      } else fallback ??= match
    }
  }
  return fallback
}

export function resultUrl(hit: { href: string; collection: string; page: number | null }, query: string) {
  if (hit.collection !== 'references') return hit.href
  return hit.href + '?q=' + encodeURIComponent(query) + (hit.page ? '#page-' + hit.page : '')
}

// The index includes document metadata. Keep storage syntax out of result cards.
export function resultSnippet(hit: { snippet: string; collection: string }) {
  const snippet = hit.snippet.replace(/^@@[^\n]*\n/, '')
  if (hit.collection === 'handbook' && snippet.startsWith('---')) {
    return snippet.match(/^description:\s*(.+)$/m)?.[1] ?? ''
  }
  if (hit.collection === 'projects') return snippet.replace(/<Cite id="[^"]+"\s*\/>/g, '')
  if (hit.collection === 'references' && /(?:sha256:|^> Provenance:|^markdownPath:)/m.test(snippet)) return ''
  return snippet
}
