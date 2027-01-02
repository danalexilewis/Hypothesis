// Convert only known public article addresses. Never forward a pasted query
// string, fragment or arbitrary host to a provider.
export function articleAddress(input: string): string | undefined {
  const text = input.trim()
  if (/^hypothesis:/i.test(text)) return text
  const doi = /^https:\/\/(?:dx\.)?doi\.org\/([^?#\s]+)(?:[?#]\S*)?$/i.exec(text)
  if (doi) return 'hypothesis://article/doi/' + doi[1]
  const pmid = /^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/([1-9]\d{0,8})\/?(?:[?#]\S*)?$/i.exec(text)
  if (pmid) return 'hypothesis://article/pmid/' + pmid[1]
}

export function originalUrl(link: string | null): string | null {
  if (link?.startsWith('hypothesis://article/doi/'))
    return link.replace('hypothesis://article/doi/', 'https://doi.org/')
  if (link?.startsWith('hypothesis://article/pmid/'))
    return link.replace('hypothesis://article/pmid/', 'https://pubmed.ncbi.nlm.nih.gov/') + '/'
  return null
}
