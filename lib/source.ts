import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { cache } from 'react'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { hypothesisRoot } from '@/src/core/paths'
import { handbookTopics } from './handbook-topics'

const slugs = handbookTopics.map(([slug]) => slug)
export const handbookSlugs = slugs
export const handbookPage = cache(async (slug?: string[]) => {
  const name = slug?.length ? slug.join('/') : 'index'
  if (!slugs.includes(name as typeof slugs[number])) return null
  const directory = process.env.HYPOTHESIS_HANDBOOK_DIR ?? path.join(hypothesisRoot(), 'content/handbook')
  const file = await readFile(path.join(directory, name + '.mdx'), 'utf8')
  const parsed = parseFrontmatter(file)
  if (!parsed) return null
  return { slug: name, title: String(parsed.data.title ?? ''), description: String(parsed.data.description ?? ''), body: parsed.body }
})
