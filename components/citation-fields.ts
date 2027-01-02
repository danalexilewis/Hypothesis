// Suggest editable fields only when the bibliography has clear boundaries.
// Never use the entire raw reference as a default online query.
export function citationFields(reference: string) {
  const text = reference
    .replace(/^\s*(?:\[\d+\]|\d+[.)])\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
  const date = /\b(?:18|19|20)\d{2}\b/.exec(text)
  const year = date?.[0] ?? ''
  const quoted = /[“"]([^”"]{4,300})[”"]/.exec(text)?.[1]
  const dated = /^(?:.{1,250}?)\(?\b(?:18|19|20)\d{2}[a-z]?\)?[.,:]?\s+(.+?)\.(?:\s|$)/.exec(text)
  const surname = /^([\p{L}’'-]+),\s*[\p{Lu}]/u.exec(text)?.[1]
  const first = /^([\p{Lu}][\p{L}’'-]+(?: [\p{Lu}][\p{L}’'-]+){0,2})(?:,| and |\. | \()/u.exec(text)?.[1]
  const author = surname ?? first ?? ''
  const afterAuthor = author ? /^(?:[^.]{1,70})\.\s+(.{5,300}?)\.(?:\s|$)/.exec(text)?.[1] : ''
  const proposal = (quoted || dated?.[1] || afterAuthor || '').replace(/[,.]$/, '').trim()
  const title = proposal.length <= 300 && !/https?:|\b(?:arxiv|doi|pmid)\b|@|\[\d+\]/i.test(proposal) ? proposal : ''
  return { title, author, year }
}
