import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { ensureCollections } from './qmd'

it('keeps matching collections and repoints collections that belong to another library', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'hypothesis-qmd-collections-'))
  const root = path.join(directory, 'library')
  const other = path.join(directory, 'other')
  const names = ['references', 'handbook', 'notes']
  try {
    await Promise.all([root, other].flatMap(base => names.map(name => mkdir(path.join(base, 'content', name), { recursive: true }))))
    const configured = new Map(names.map(name => [name, path.join(root, 'content', name)]))
    configured.set('references', path.join(other, 'content', 'references'))
    const changes: string[][] = []
    const run = async (args: string[]) => {
      const operation = args[3], name = args[4]
      if (operation === 'list') return { stdout: names.map(item => `${item} (qmd://${item}/)\n  Pattern:  **/*.{md,mdx}`).join('\n\n') }
      if (operation === 'show') return { stdout: `Collection: ${name}\n  Path:     ${configured.get(name)}\n  Pattern:  **/*.{md,mdx}\n` }
      changes.push(args)
      return { stdout: '' }
    }
    await ensureCollections(root, run)
    expect(changes).toEqual([
      ['--index', 'hypothesis', 'collection', 'remove', 'references'],
      ['--index', 'hypothesis', 'collection', 'add', path.join(root, 'content', 'references'), '--name', 'references', '--mask', '**/*.{md,mdx}'],
    ])
  } finally { await rm(directory, { recursive: true, force: true }) }
})
