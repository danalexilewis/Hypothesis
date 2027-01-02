import { sha256 } from '../src/core/paths'
import { passageKey, type Page, type Selection } from '../src/core/reading'

function locationToken(span: Selection) {
  const key = passageKey(span)
  return key + '-' + sha256(key + '\n' + span.exact)
}

export function referenceJump(id: string, sourceSha256: string, span: Selection, back: string): string {
  const params = new URLSearchParams({ jump: locationToken(span), source: sourceSha256, back })
  return '/references/' + id.split('/').map(encodeURIComponent).join('/') + '?' + params
}

export function resolveReferenceJump(pages: Page[], token: unknown): Selection | undefined {
  if (typeof token !== 'string' || !/^\d+-\d+-\d+-[a-f0-9]{64}$/.test(token)) return
  const [page, start, length] = token.split('-').slice(0, 3).map(Number)
  const candidates = pages.filter((p) => p.number === page)
  if (candidates.length !== 1 || !length || start + length > candidates[0].text.length) return
  const span = { page, start, exact: candidates[0].text.slice(start, start + length) }
  if (locationToken(span) === token) return span
}

export function referenceBack(back: unknown) {
  if (typeof back !== 'string' || !/^\/(?:graph)?(?:[?#]|$)/.test(back)) return '/'
  const url = new URL(back, 'http://localhost')
  const allowed = ['q', 'scope', 'offset', 'work', 'filter', 'view', 'page', 'review', 'paper']
  for (const key of url.searchParams.keys()) {
    if (!allowed.includes(key) || url.searchParams.getAll(key).length !== 1) return '/'
  }
  return url.pathname + url.search + url.hash
}
