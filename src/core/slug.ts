export function slugifyPath(relativePath: string): string {
  return relativePath
    .replace(/\.pdf$/i, '')
    .split(/[/\\]/)
    .map((part) =>
      part
        .normalize('NFKC')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase(),
    )
    .filter(Boolean)
    .join('/')
}

export function uniqueSlug(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}
