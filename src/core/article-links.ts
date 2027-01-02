import { hasSensitiveContent } from './share-safety'
import { normalizeDoi } from './watch'

type Identity = { doi?: string; pmid?: string; hash?: string }
const digest = /^[a-f0-9]{64}$/
const pubmed = /^[1-9]\d{0,8}$/

// Links contain no library ID, title, local address, peer credentials or filename.
export function articleLink({ doi, pmid, hash }: Identity) {
  const normalized = normalizeDoi(doi)
  if (normalized && !normalized.split('/').some((s) => s === '.' || s === '..') && !hasSensitiveContent(normalized))
    return (
      'hypothesis://article/doi/' +
      encodeURIComponent(normalized).replace(/%2F/g, '/').replaceAll('(', '%28').replaceAll(')', '%29')
    )
  if (pmid && pubmed.test(pmid)) return 'hypothesis://article/pmid/' + pmid
  if (hash && digest.test(hash)) return 'hypothesis://article/sha256/' + hash
  return null
}

export function parseArticleLink(input: unknown): (Identity & { page?: number }) | null {
  if (typeof input !== 'string' || input.length > 768 || /[\s\\#]/.test(input)) return null
  const match = /^hypothesis:\/\/article\/(doi|pmid|sha256)\/([^?]+)(?:\?page=([1-9]\d{0,4}))?$/i.exec(input)
  if (!match) return null
  const [, kind, raw, page] = match
  let value: string
  try {
    value = decodeURIComponent(raw).toLowerCase()
  } catch {
    return null
  }
  const identity =
    kind.toLowerCase() === 'doi' ? { doi: value } : kind.toLowerCase() === 'pmid' ? { pmid: value } : { hash: value }
  if (!articleLink(identity) || (identity.doi && normalizeDoi(value) !== value)) return null
  return { ...identity, ...(page && { page: Number(page) }) }
}
