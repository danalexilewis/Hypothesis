import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hypothesisClient } from '../client'
import { contract } from '../contract'
import { parseQmdJson } from '../core/qmd'

let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'hypothesis-search-'))
  vi.stubEnv('HYPOTHESIS_SKIP_INDEX', '1')
  vi.stubEnv('HYPOTHESIS_STATE_DIR', root)
  vi.stubEnv('HYPOTHESIS_QMD_CLI', path.join(root, 'qmd.cjs'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(root, { recursive: true, force: true })
})

it('scopes before ranking and pages mixed results without losing the first excluded paper', async () => {
  await writeFile(
    path.join(root, 'qmd.cjs'),
    `
    const args = process.argv.slice(2)
    if (args.includes('--version')) process.exit(0)
    const rows = [
      ...Array(20).fill('notes'), 'references', ...Array(101).fill('handbook')
    ].map((collection, i) => ({ file: 'qmd://' + collection + '/' + i + '.md', collection }))
    const filtered = args.includes('-c') ? rows.filter(r => r.collection === args[args.indexOf('-c') + 1]) : rows
    console.log(JSON.stringify(filtered.slice(0, Number(args[args.indexOf('-n') + 1]))))
  `,
  )
  const client = hypothesisClient(root)
  const query = { q: 'alpine', limit: '20' }
  const first = (await client.search({ query }))._unsafeUnwrap()
  expect(first.hits).toHaveLength(20)
  expect(first.hits.every((hit) => hit.collection === 'notes')).toBe(true)
  expect(first.more).toBe(true)
  const next = (await client.search({ query: { ...query, offset: '20' } }))._unsafeUnwrap()
  expect(next.hits[0].href).toBe('/references/20')
  const papers = (await client.search({ query: { ...query, collection: 'references' } }))._unsafeUnwrap()
  expect(papers.hits).toEqual([next.hits[0]])
  expect(papers.more).toBe(false)
  const last = (await client.search({ query: { ...query, collection: 'handbook', offset: '99' } }))._unsafeUnwrap()
  expect(last.hits).toHaveLength(1)
  expect(last.more).toBe(false)
})

it('rejects blank queries, invalid scopes and out-of-window offsets', () => {
  for (const query of [{ q: '  ' }, { q: 'x', collection: 'projects' }, { q: 'x', offset: '100' }]) {
    expect(contract.search.query.safeParse(query).success).toBe(false)
  }
})

it('reports an unavailable index when QMD cannot start', async () => {
  const result = await hypothesisClient(root).search({ query: { q: 'alpine' } })
  expect(result.isErr() && result.error.code).toBe('search_unavailable')
})

it('avoids choosing a page for a repeated phrase spanning two headings', () => {
  const snippet = '## Page 2\n\nalpine\n\n## Page 3\n\nalpine'
  expect(
    parseQmdJson(JSON.stringify([{ snippet }, { snippet: '## Page 3\n\nalpine' }])).map((hit) => hit.page),
  ).toEqual([null, 3])
})

it('uses only headings at or before the QMD match line', () => {
  const snippet = '@@ -4,4 @@ (3 before, 3 after)\n\nalpine\n\n## Page 2'
  const repeated = '@@ -3,5 @@ (2 before, 0 after)\n## Page 1\nalpine\n\n## Page 2\nalpine'
  expect(
    parseQmdJson(
      JSON.stringify([
        { snippet, line: 5 },
        { snippet: repeated, line: 4 },
        { snippet: repeated, line: 7 },
      ]),
    ).map((hit) => hit.page),
  ).toEqual([null, 1, 2])
})
