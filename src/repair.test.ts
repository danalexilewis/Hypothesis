import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { sha256, writeText } from './core/paths'
import { loadFailures, loadManifest, saveFailures } from './core/store'
import { repairFailures } from './repair'

vi.mock('@grok/sdk', () => ({
  Grok: class {
    constructor() { throw new Error('These checks must run before transcription') }
  },
}))

const roots: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-repair-'))
  roots.push(root)
  vi.stubEnv('XAI_API_KEY', 'unused-test-key')
  const pdfPath = path.join(root, 'fixture.pdf')
  const sourceSha256 = sha256('fixture')
  await writeFile(pdfPath, 'fixture')
  await saveFailures(root, [{ id: 'fixture', pdfPath, reason: 'scan', sourceSha256, detail: '', at: 'test' }])
  return { root, pdfPath, cache: path.join(root, 'library', 'llm-cache', sourceSha256 + '.md') }
}

it('keeps replaced files out of transcription until reimported', async () => {
  const { root, pdfPath } = await setup()
  await writeFile(pdfPath, 'replacement')
  const [receipt] = await repairFailures(root, 'test')
  expect(receipt.decision).toBe('error')
  expect(receipt.detail).toContain('Nothing was sent')
  expect(await loadFailures(root)).toHaveLength(1)
})

it('removes a refused transcription from the cache and repair queue', async () => {
  const { root, cache } = await setup()
  await writeText(cache, '## Page 1\n\nClinic letter')
  const [receipt] = await repairFailures(root, 'test')
  expect(receipt).toMatchObject({ decision: 'refused', pdfPath: '[withheld]', id: null })
  await expect(readFile(cache)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await loadFailures(root)).toEqual([])
  expect((await loadManifest(root)).documents).toEqual({})
})
