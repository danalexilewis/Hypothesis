type Identifier = { doi?: string; pmid?: string }

// A shared identifier cannot overrule a conflicting one. Multiple candidate
// versions are ambiguous even when the search provider ranks one first.
export function exactReference<T extends Identifier>({ doi, pmid }: Identifier, items: T[]): T | undefined {
  const matches = items.filter((item) => {
    if (doi && item.doi && doi !== item.doi) return false
    if (pmid && item.pmid && pmid !== item.pmid) return false
    return (doi && doi === item.doi) || (pmid && pmid === item.pmid)
  })
  return matches.length === 1 ? matches[0] : undefined
}
