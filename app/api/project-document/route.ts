import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseFrontmatter } from '@/src/core/frontmatter'
import { reindex } from '@/src/core/library'
import { hypothesisRoot, projectsDir, writeText } from '@/src/core/paths'
import { listProjectSlugs } from '@/src/core/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => null)) as { slug?: unknown; body?: unknown } | null
  const slug = typeof payload?.slug === 'string' ? payload.slug : ''
  const body = typeof payload?.body === 'string' ? payload.body : ''
  if (!SLUG.test(slug)) return Response.json({ message: 'That project name is not valid.' }, { status: 400 })
  const root = hypothesisRoot()
  const slugs = await listProjectSlugs(root)
  if (!slugs.includes(slug)) return Response.json({ message: 'No project with that name.' }, { status: 404 })
  const file = path.join(projectsDir(root), slug, 'project.mdx')
  const raw = await readFile(file, 'utf8')
  const parsed = parseFrontmatter(raw)
  const front = parsed ? raw.slice(0, raw.length - parsed.body.length) : '---\ntitle: "Project"\n---\n\n'
  await writeText(file, `${front.replace(/\s*$/, '')}\n\n${body.replace(/^\n+/, '')}`)
  await reindex(root, 'import')
  return Response.json({ slug })
}
