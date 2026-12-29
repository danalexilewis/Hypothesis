import { fromMarkdown } from 'mdast-util-from-markdown'
import { toString } from 'mdast-util-to-string'
import type { Nodes } from 'mdast'
import { stringify } from 'yaml'
import { z } from 'zod'
import { citationsSchema, webLink, type Citations } from './citation-types'
import { citationPrefix, emptyCitations, escapeMarkdown, formatCitations, withReferences, withoutReferences } from './citations'
import { parseFrontmatter } from './frontmatter'
import { decodeSourceText, MAX_TEXT_BYTES } from './text-preview'

export class CopyError extends Error {}

function publicLink(href: string) {
  if (!webLink(href)) return false
  const host = new URL(href).hostname.toLowerCase().replace(/\.$/, '')
  return !/^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[)/.test(host)
    && host.includes('.') && !/\.(?:localhost|local|internal)$/.test(host)
}

// Keep what the writer typed. Drop hidden link targets, comments, title
// attributes and attachments. Never resolve a local link on a reader's device.
function portableBody(body: string) {
  const tree = fromMarkdown(body)
  const definitions = new Map<string, string>()
  const edits: { start: number; end: number; text: string }[] = []
  function collect(node: Nodes) {
    if (node.type === 'definition') definitions.set(node.identifier, node.url)
    if ('children' in node) node.children.forEach(collect)
  }
  collect(tree)
  function visit(node: Nodes) {
    let text: string | undefined
    if (node.type === 'definition' || node.type === 'html') text = ''
    if (node.type === 'image' || node.type === 'imageReference') text = escapeMarkdown(node.alt ?? '')
    if (node.type === 'link' || node.type === 'linkReference') {
      const href = node.type === 'link' ? node.url : definitions.get(node.identifier) ?? ''
      const label = escapeMarkdown(toString(node, { includeHtml: false }))
      if (publicLink(href)) text = '[' + label + '](<' + href + '>)'
      else if (href.startsWith(citationPrefix) && /^#hyp-cite-[a-z0-9-]{1,64}$/.test(href))
        text = '[' + label + '](' + href + ')'
      else text = label
    }
    if (text !== undefined) {
      const start = node.position?.start.offset
      const end = node.position?.end.offset
      if (start == null || end == null) throw new CopyError('Check the links in your draft and try again.')
      edits.push({ start, end, text })
    } else if ('children' in node) node.children.forEach(visit)
  }
  visit(tree)
  let output = '', offset = 0
  for (const edit of edits) {
    output += body.slice(offset, edit.start) + edit.text
    offset = edit.end
  }
  return output + body.slice(offset)
}

const requestSchema = z.object({
  title: z.string().trim().min(1).max(1000).regex(/^[^\r\n\x00-\x1f\x7f]+$/),
  body: z.string().min(1).max(MAX_TEXT_BYTES),
  citations: citationsSchema.optional(),
})

export function createMarkdownCopy(input: unknown) {
  const { title, body, citations } = requestSchema.parse(input)
  const draft = formatCitations(portableBody(body).trim(), citations ?? emptyCitations())
  if (!draft.body) throw new CopyError('Write some text in the draft before saving a copy.')
  if (draft.missing.length) throw new CopyError('Repair the unresolved citations before saving a copy.')
  // Build a new header from the allowlisted fields. No raw notebook front
  // matter or private highlight ever enters the exported document.
  const records: Citations = {
    ...draft.citations,
    works: draft.citations.works.map(({ sourceSha256, title, author, year, url, unverified }) => ({
      sourceSha256, title, author, year, unverified, url: url && publicLink(url) ? url : undefined,
    })),
  }
  const header = stringify({ hypothesisDraft: 1, title, hypothesisCitations: records }, { lineWidth: 0 })
  const text = '---\n' + header + '---\n\n' + withReferences(draft.body, records) + '\n'
  if (/(?:\bfile:\/\/|[a-z]:[\\/]{1,2}|(?:^|[\s("'<>])(?:~\/|\/(?:Users|home|private|tmp|Volumes|notes|references|projects|graph)\/))/im.test(text.replaceAll(/https?:\/\//gi, '')))
    throw new CopyError('A local path appears in the draft or its references. Remove it before saving a copy.')
  if (Buffer.byteLength(text) > MAX_TEXT_BYTES) throw new CopyError('This Markdown copy exceeds the 4 MB import limit.')
  try { decodeSourceText(Buffer.from(text)) } catch {
    throw new CopyError('The copy did not pass the local import checks. Check the text and reference details for sensitive information.')
  }
  return text
}

export type ReviewDraft = { title?: string; body: string; citations?: Citations; problem: boolean }

// This is a reading view of an already approved source. Keep the original
// Markdown, including line endings and front matter, for exact selections.
export function readMarkdownCopy(source: string): ReviewDraft | null {
  if (!/^\uFEFF?---\r?\n/.test(source) || !source.includes('\nhypothesisDraft:')) return null
  const text = source.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  try {
    const parsed = parseFrontmatter(text)
    if (!parsed?.data || !Object.hasOwn(parsed.data, 'hypothesisDraft')) return null
    if (parsed.data.hypothesisDraft !== 1) return { body: parsed.body, problem: true }
    const title = typeof parsed.data.title === 'string' ? parsed.data.title : undefined
    const result = citationsSchema.safeParse(parsed.data.hypothesisCitations)
    const body = parsed.body.trim()
    if (!result.success) return { title, body, problem: true }
    const draft = formatCitations(withoutReferences(body), result.data)
    const problem = !!draft.missing.length || draft.citations.targets.length !== result.data.targets.length
    // When links were damaged, leave the visible references intact. The
    // remaining unambiguous links can still be inspected individually.
    return { title, body: problem ? body : draft.body, citations: draft.citations, problem }
  } catch {
    return { body: text, problem: true }
  }
}
