import { passageKey, textBlocks, type Page, type Selection } from '../src/core/reading'
import { isUnpagedSource, studyPages } from '../src/core/source-text'
export { studyPages }

function escapeLiteral(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// Search only rendered source blocks. Offsets from case-insensitive regexes
// still refer to the original UTF-16 string, even when case folding changes length.
function locate(pages: Page[], query: string, hint: number | null, unpaged: boolean) {
  const q = query.trim()
  if (!q) return
  const phrase = new RegExp(escapeLiteral(q), 'iu')
  const terms = new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu))
  let best: { selection: Selection; snippet: string; rank: number } | undefined
  for (const page of pages) {
    for (const block of textBlocks(page, unpaged)) {
      const { text } = block
      if (text === '<!-- furniture -->' || /^!\[\]\(figures\/p\d+-\d+\.png\)$/.test(text)) continue
      const literal = phrase.exec(text)
      let start = literal?.index
      let end = start == null ? 0 : start + q.length
      if (!literal && terms.size > 1) {
        // Require every keyword in one short span, in any order.
        const positions = new Map<string, number>()
        for (const word of text.matchAll(/[\p{L}\p{N}]+/gu)) {
          const term = word[0].toLowerCase()
          if (!terms.has(term)) continue
          positions.delete(term)
          positions.set(term, word.index)
          if (positions.size !== terms.size) continue
          const first = positions.values().next().value!
          end = word.index + word[0].length
          if (end - first <= 240) {
            start = first
            break
          }
        }
      }
      if (start == null) continue
      const rank = (block.heading ? 0 : 4) + (hint === page.number ? 2 : 0) + (literal ? 1 : 0)
      if (best && best.rank >= rank) continue
      best = {
        selection: { page: page.number, start: block.start + start, exact: text.slice(start, end) },
        snippet: text.slice(Math.max(0, start - 110), end + 150),
        rank,
      }
      if (rank === 7 || (!hint && rank === 5)) return best
    }
  }
  return best
}

export function matchPassage(body: string, query: string, hint: number | null, method = '') {
  const unpaged = isUnpagedSource(method)
  const match = locate(studyPages(body, method), query, hint, unpaged)
  if (!match) return
  return {
    page: unpaged ? null : match.selection.page,
    snippet: match.snippet,
    passage: passageKey(match.selection),
  }
}

export function resolvePassage(pages: Page[], query: string, passage: string, unpaged: boolean) {
  const page = pages.find(p => String(p.number) === passage.split('-')[0])
  if (!page) return
  const match = locate([page], query, page.number, unpaged)
  if (match && passageKey(match.selection) === passage) return match.selection
}

type SearchWindow = { scope?: string; offset?: number }

export function searchParamsFor(query: string, { scope, offset }: SearchWindow) {
  return '?q=' + encodeURIComponent(query) +
    (scope ? '&scope=' + encodeURIComponent(scope) : '') +
    (offset && Number.isSafeInteger(offset) && offset > 0 ? '&offset=' + offset : '')
}

export function resultUrl(hit: SearchWindow & {
  href: string; collection: string; page: number | null; passage?: string
}, query: string) {
  if (hit.collection !== 'references') return hit.href
  const href = hit.href + searchParamsFor(query, hit)
  if (hit.passage) return href + '&passage=' + encodeURIComponent(hit.passage)
  return href + (hit.page ? '#page-' + hit.page : '')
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
