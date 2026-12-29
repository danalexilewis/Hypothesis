import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, it, expect } from 'vitest'
import { hypothesisClient } from './client'
import { buildGraph } from './core/store'

let root = ''
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }) })

it('keeps legacy projects readable and unchanged while rejecting project writes', async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hypothesis-project-'))
  const directory = path.join(root, 'content', 'projects', 'review')
  await mkdir(directory, { recursive: true })
  const draft = '---\ntitle: Review\n---\n\nMy draft.\n'
  const citations = JSON.stringify({ quotes: [], hits: [] })
  await writeFile(path.join(directory, 'project.mdx'), draft)
  await writeFile(path.join(directory, 'quotes.json'), citations)
  const client = hypothesisClient(root)
  const read = await client.project({ query: { slug: 'review' } })
  expect(read.isOk() && read.value.body).toContain('My draft.')
  expect((await client.createProject({ body: { title: 'New' } })).isErr()).toBe(true)
  expect((await client.saveHit({ body: { project: 'review', referenceId: 'paper', title: 'Paper', snippet: '', page: null } })).isErr()).toBe(true)
  expect((await client.saveQuote({ body: { project: 'review', referenceId: 'paper', page: 1, exact: 'Text' } })).isErr()).toBe(true)
  expect((await buildGraph(root)).nodes.some(node => node.kind === 'project')).toBe(false)
  expect(await readFile(path.join(directory, 'project.mdx'), 'utf8')).toBe(draft)
  expect(await readFile(path.join(directory, 'quotes.json'), 'utf8')).toBe(citations)
})
