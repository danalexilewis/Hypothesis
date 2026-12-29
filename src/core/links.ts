import { toString } from 'mdast-util-to-string'
import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Nodes } from 'mdast'

export interface Target {
  kind: 'Paper' | 'Note' | 'Citation'
  title: string
  href: string
  excerpt?: string
  sourceSha256?: string
}

export function mention(item: Target) {
  const label = item.title.replace(/\s+/g, ' ').replace(/[\\[\]*_`<>]/g, '\\$&')
  return '[@' + label + '](' + item.href.replaceAll('(', '%28').replaceAll(')', '%29') + ')'
}

export function links(body: string) {
  const urls = new Set<string>()
  function walk(node: Nodes) {
    if (node.type === 'link' && /^\/(notes|references|graph|projects)\b/.test(node.url)) urls.add(node.url)
    if ('children' in node) node.children.forEach(walk)
  }
  if (body.includes('](')) walk(fromMarkdown(body))
  return urls
}

export function pointsTo(urls: Set<string>, target: string) {
  return Array.from(urls).some((u) => u === target || u.startsWith(target + '#') || u.startsWith(target + '?'))
}

export function todoUrl(target: string) {
  return '/todos?link=' + encodeURIComponent(target)
}

export function visibleText(body: string) {
  function text(node: Nodes): string {
    if (node.type === 'break') return ' '
    if ('children' in node)
      return node.children
        .map(text)
        .join(
          node.type === 'paragraph' ||
            node.type === 'heading' ||
            node.type === 'link' ||
            node.type === 'emphasis' ||
            node.type === 'strong'
            ? ''
            : '\n',
        )
    return toString(node, { includeHtml: false })
  }
  return text(fromMarkdown(body))
}

// Count the note's visible text separately from the source passages and metadata.
export function wordCount(body: string) {
  return visibleText(body).match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0
}
