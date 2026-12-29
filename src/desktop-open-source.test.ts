import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sha256 } from './core/paths'
import { GET } from '../app/source-files/[...id]/route'

const { openVerifiedSource, readVerifiedSource, removeOldOpenedSources } = createRequire(import.meta.url)('./core/open-source.cjs')
afterEach(() => vi.unstubAllEnvs())

describe('opening verified local originals', () => {
  it.each([
    ['markdown', 'md', 'text/markdown; charset=utf-8'],
    ['text', 'txt', 'text/plain; charset=utf-8'],
    ['docx', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])('opens and downloads the exact %s source, then refuses replacement bytes', async (format, extension, mime) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-source-open-'))
    try {
      const root = path.join(dir, 'root'), state = path.join(dir, 'state')
      await mkdir(path.join(root, 'library'), { recursive: true }); await mkdir(path.join(root, 'Sources'))
      const bytes = Buffer.from('Synthetic original document bytes')
      const hash = sha256(bytes), id = `local-${hash}-${format}`, sourcePath = path.join(root, 'Sources', `${hash}.${extension}`)
      await writeFile(sourcePath, bytes)
      await writeFile(path.join(root, 'library/manifest.json'), JSON.stringify({ documents: { [id]: { method: 'local-text', sourcePath, sourceFormat: format, sourceSha256: hash } } }))
      vi.stubEnv('HYPOTHESIS_ROOT', root)
      let opened = ''
      expect(await openVerifiedSource(root, state, id, async (file: string) => { opened = file; return '' })).toEqual({ ok: true })
      expect(path.extname(opened)).toBe(`.${extension}`)
      expect(await readFile(opened)).toEqual(bytes)
      const response = await GET(new Request('http://localhost/'), { params: Promise.resolve({ id: [id] }) })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe(mime)
      expect(response.headers.get('content-disposition')).toBe(`attachment; filename="original.${extension}"`)
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
      expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
      await writeFile(sourcePath, 'Changed source')
      let called = false
      expect((await openVerifiedSource(root, state, id, async () => { called = true; return '' })).ok).toBe(false)
      expect(called).toBe(false)
      expect((await GET(new Request('http://localhost/'), { params: Promise.resolve({ id: [id] }) })).status).toBe(404)
      const old = new Date(Date.now() - 25 * 60 * 60_000)
      await utimes(path.dirname(opened), old, old)
      await removeOldOpenedSources(state)
      await expect(readFile(opened)).rejects.toThrow()
    } finally { await rm(dir, { recursive: true, force: true }) }
  })

  it('rejects nonlocal entries, paths outside Sources and symlinks', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-source-path-'))
    try {
      const root = path.join(dir, 'root')
      await mkdir(path.join(root, 'library'), { recursive: true }); await mkdir(path.join(root, 'Sources'))
      const bytes = Buffer.from('Safe source'), hash = sha256(bytes), id = `local-${hash}-text`
      const outside = path.join(dir, 'outside.txt'), target = path.join(root, 'Sources', `${hash}.txt`)
      await writeFile(outside, bytes)
      const manifestPath = path.join(root, 'library/manifest.json')
      async function entry(method: string, sourcePath: string) { await writeFile(manifestPath, JSON.stringify({ documents: { [id]: { method, sourcePath, sourceFormat: 'text', sourceSha256: hash } } })) }
      await entry('shared-markdown', outside)
      await expect(readVerifiedSource(root, id)).rejects.toThrow()
      await entry('local-text', outside)
      await expect(readVerifiedSource(root, id)).rejects.toThrow()
      await symlink(outside, target)
      await entry('local-text', target)
      await expect(readVerifiedSource(root, id)).rejects.toThrow()
      await expect(readVerifiedSource(root, '../outside')).rejects.toThrow()
    } finally { await rm(dir, { recursive: true, force: true }) }
  })
})
