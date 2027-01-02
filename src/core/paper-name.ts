// Pure, so the preview can show the same name the import will use.

const ascii = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/ß/g, 'ss').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd').replace(/[æÆ]/g, 'ae')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

function clipped(value: string, max: number): string {
  if (value.length <= max) return value
  const cut = value.slice(0, max + 1)
  return cut.slice(0, cut.lastIndexOf('-') > 0 ? cut.lastIndexOf('-') : max)
}

/** `2025-smith-regional-migratory-osteoporosis`: year, first author's family name, short title. */
export function paperName(input: { published?: string; author?: string; title: string }): string {
  const year = /^(\d{4})(?:-|$)/.exec(input.published?.trim() ?? '')?.[1] ?? 'undated'
  const author = clipped(ascii(input.author ?? ''), 40) || 'unknown'
  const title = clipped(ascii(input.title.replace(/\.pdf$/i, '')), 60) || 'untitled-paper'
  return `${year}-${author}-${title}`
}
