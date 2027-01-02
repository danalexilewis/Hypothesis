import { readFile } from 'node:fs/promises'
import { articleLink, parseArticleLink } from './article-links'
import { readDiscoveries } from './discoveries'
import { parseFrontmatter } from './frontmatter'
import { readReferenceGraph } from './reference-graph'
import { exactReference } from './reference-identity'
import { identifierOf, LinkError, stageLink } from './saved-links'
import { matchesSourceText } from './source-integrity'
import { loadManifest } from './store'
import type { ManifestDocument } from './types'

type Target = NonNullable<ReturnType<typeof parseArticleLink>>

async function sharedIdentity(doc: ManifestDocument) {
  if (!doc.method.startsWith('shared-')) return
  const parsed = await readFile(doc.markdownPath, 'utf8')
    .then(parseFrontmatter)
    .catch(() => null)
  if (!parsed || !matchesSourceText(parsed, doc.method, doc.sourceSha256)) return
  const reported = parsed.data.reported_source_sha256
  const hash = typeof reported === 'string' ? reported : undefined
  try {
    const url = (parsed.data.citation as { url?: string })?.url
    return { hash, ...(url ? identifierOf(new URL(url)) : {}) }
  } catch {
    return { hash }
  }
}

export async function linkForPaper(root: string, doc: ManifestDocument) {
  const identity = doc.method.startsWith('shared-')
    ? await sharedIdentity(doc)
    : (await readReferenceGraph(root)).works.find((w) => w.sourceIds.includes(doc.id))
  return articleLink({ hash: doc.sourceSha256, ...identity })
}

async function localPaper(root: string, target: Target) {
  const { documents } = await loadManifest(root)
  const docs = Object.values(documents)
  const exact = target.hash && docs.find((d) => d.sourceSha256 === target.hash)
  if (exact) return exact.id
  if (target.doi || target.pmid) {
    const work = exactReference(target, (await readReferenceGraph(root)).works)
    if (work?.sourceIds.length) return work.sourceIds[0]
  }
  // A peer's claimed source is only a navigation hint. Never fold it into
  // the verified graph. The reader retains its unverified-source warning.
  const candidates = []
  for (const doc of docs) {
    if (!doc.method.startsWith('shared-')) continue
    const claim = await sharedIdentity(doc)
    if (claim && ((target.hash && target.hash === claim.hash) || exactReference(target, [claim])))
      candidates.push(doc.id)
  }
  if (candidates.length === 1) return candidates[0]
}

function reader(id: string, page?: number) {
  return '/references/' + id.split('/').map(encodeURIComponent).join('/') + (page ? '#page-' + page : '')
}

export async function openArticle(root: string, raw: unknown, fetcher: typeof fetch = fetch) {
  const target = parseArticleLink(raw)
  if (!target) throw new LinkError('This Hypothesis article link is invalid.')
  const id = await localPaper(root, target)
  if (id) return { href: reader(id, target.page) }
  if (target.hash) return { href: '/?view=findings&shared=' + target.hash }
  const url = target.doi
    ? 'https://doi.org/' + encodeURIComponent(target.doi).replace('%2F', '/')
    : 'https://pubmed.ncbi.nlm.nih.gov/' + target.pmid + '/'
  const waiting = (await readDiscoveries(root)).items.find((item) => {
    if (item.url === url) return true
    return !!exactReference(target, [item])
  })
  if (waiting) return { href: '/?view=findings&finding=' + waiting.key }
  const result = await stageLink(root, { url }, fetcher, true)
  if (result.status === 'in library') {
    const match = await localPaper(root, result)
    if (!match) throw new LinkError('The returned identifiers conflict. Check the paper in your library.')
    return { href: reader(match, target.page) }
  }
  return { href: '/?view=findings&finding=' + result.key }
}
