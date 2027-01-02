import { changeDiscovery, readDiscoveries } from './discoveries'
import { clinicalFindings } from './gate'
import { withLibraryMutation } from './library-mutation'
import { sha256 } from './paths'
import { heldIdentifiers, stageFindings, stagedKeys } from './suggestions'
import { decodeForGate, getAllowed, lookupProvider, normalizeDoi, safeFeedUrl } from './watch'

export class LinkError extends Error {}
export type SavedLink = { status: 'saved' | 'waiting' | 'in library'; title: string }

export function identifierOf(url: URL): { query: string; doi?: string; pmid?: string; pmcid?: string } | null {
  const text = decodeForGate(url.href)
  const pmid =
    /^https?:\/\/(?:www\.)?(?:pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov\/pubmed)\/([1-9]\d{0,8})(?:[/?#]|$)/i.exec(
      text,
    )?.[1]
  if (pmid) return { pmid, query: `EXT_ID:${pmid} AND SRC:MED` }
  const pmcid =
    /^https?:\/\/(?:pmc\.ncbi\.nlm\.nih\.gov|(?:www\.)?ncbi\.nlm\.nih\.gov\/pmc)\/articles\/(PMC\d{1,12})(?:[/?#]|$)/i
      .exec(text)?.[1]
      .toUpperCase()
  if (pmcid) return { pmcid, query: `PMCID:${pmcid}` }
  if (url.hostname === 'doi.org') {
    const doi = normalizeDoi(decodeForGate(url.pathname.slice(1)))
    return doi ? { doi, query: `DOI:"${doi}"` } : null
  }
  // Publisher addresses often carry the DOI, sometimes followed by a view name.
  const path = decodeForGate(url.pathname)
  const doi = normalizeDoi(
    /10\.\d{4,9}\/[^\s?#]+/.exec(path)?.[0].replace(/\/(?:full|abstract|pdf|epdf|html|meta)?\/?$/i, ''),
  )
  return doi ? { doi, query: `DOI:"${doi}"` } : null
}

// Saves a link the person pasted. A recognised article is looked up in Europe PMC
// by its identifier alone. The page itself is never fetched.
export async function saveLink(root: string, input: unknown, fetcher: typeof fetch = fetch): Promise<SavedLink> {
  const { status, title } = await stageLink(root, input, fetcher)
  return { status, title }
}

async function crossrefTitle(doi: string, fetcher: typeof fetch) {
  const endpoint = 'https://api.crossref.org/works/' + encodeURIComponent(doi)
  const { message } = JSON.parse(await getAllowed(endpoint, ['api.crossref.org'], fetcher))
  if (normalizeDoi(message?.DOI) !== doi || !Array.isArray(message.title)) return
  const title = message.title[0]
  if (
    typeof title === 'string' &&
    title.trim() &&
    title.length <= 1000 &&
    !clinicalFindings(decodeForGate(title)).length
  )
    return title.trim()
}

export async function stageLink(root: string, input: unknown, fetcher: typeof fetch, article = false) {
  const raw = (input as { url?: unknown } | null)?.url
  let url: URL
  try {
    if (typeof raw !== 'string' || raw.length > 2048) throw Error()
    url = new URL(/^10\.\d{4,9}\//.test(raw.trim()) ? 'https://doi.org/' + raw.trim() : raw.trim())
    if (!['http:', 'https:'].includes(url.protocol) || !safeFeedUrl(url.href)) throw Error()
  } catch {
    throw new LinkError('Paste a full web address without a password or access token.')
  }
  url.hash = ''
  const refuse = (text: string) => {
    if (clinicalFindings(decodeForGate(text)).length || clinicalFindings(text).length)
      throw new LinkError('This looks like patient data, so it was not saved.')
  }
  refuse(url.href)
  const id = identifierOf(url)
  const found =
    id &&
    (await lookupProvider('europepmc', id.query, fetcher).catch(() => null))?.staged.filter((item) =>
      id.pmid ? item.pmid === id.pmid : id.doi ? item.doi === id.doi : item.url.toUpperCase().includes(`/${id.pmcid}/`),
    )
  const paper = found?.length === 1 ? found[0] : undefined
  const title = article && id?.doi && !paper ? await crossrefTitle(id.doi, fetcher).catch(() => undefined) : undefined
  const item = {
    ...(id?.doi || paper?.doi ? { doi: id?.doi ?? paper?.doi } : {}),
    ...(id?.pmid || paper?.pmid ? { pmid: id?.pmid ?? paper?.pmid } : {}),
    title:
      paper?.title ??
      title ??
      (id?.doi
        ? 'DOI ' + id.doi
        : id?.pmid
          ? 'PubMed ' + id.pmid
          : (id?.pmcid ?? (url.hostname + decodeForGate(url.pathname)).replace(/\/$/, '').slice(0, 300))),
    url: paper?.url ?? url.href,
    publishedAt: paper?.publishedAt ?? null,
    summary: paper?.summary ?? '',
    abstract: paper?.abstract ?? null,
    source: paper ? 'Europe PMC' : title ? 'Crossref' : undefined,
  }
  refuse([item.title, item.summary, item.abstract ?? '', item.doi ?? '', item.pmid ?? ''].join('\n'))
  return withLibraryMutation(root, async () => {
    const held = await heldIdentifiers(root)
    if ([id?.doi, id?.pmid, paper?.doi, paper?.pmid].some((value) => value && held.has(value)))
      return { status: 'in library' as const, ...item }
    const key = sha256(item.url)
    const waiting = (await readDiscoveries(root)).items.find(
      (entry) => entry.key === key || (item.doi && item.doi === entry.doi) || (item.pmid && item.pmid === entry.pmid),
    )
    if (waiting) return { status: 'waiting' as const, key: waiting.key, title: waiting.title }
    if ((await stagedKeys(root)).has(key)) await changeDiscovery(root, { key, action: 'undo' })
    // A new run also brings back something the person rejected before.
    await stageFindings(root, 'link', [{ id: key.slice(0, 16), ...item }])
    return { status: 'saved' as const, key, title: item.title }
  })
}
