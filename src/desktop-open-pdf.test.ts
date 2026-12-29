import { createRequire } from 'node:module'
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sha256 } from './core/paths'
import { minimalPdf } from './core/pdf-fixture'

const { openVerifiedPdf, removeOldOpenedPdfs } = createRequire(import.meta.url)('../tools/desktop/open-pdf.cjs')

describe('opening an indexed PDF in the desktop app', () => {
  it('passes only the verified indexed bytes to the native viewer and refuses replacements', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'hypothesis-open-test-'))
    try {
      const root = path.join(dir, 'library-root'), state = path.join(dir, 'state')
      await mkdir(path.join(root, 'library'), { recursive: true })
      const pdf = path.join(root, 'original.pdf')
      const bytes = minimalPdf(['Synthetic research material with enough content for a study.'])
      await writeFile(pdf, bytes)
      await writeFile(path.join(root, 'library/manifest.json'), JSON.stringify({ documents: { 'sample-paper': { pdfPath: pdf, sourceSha256: sha256(bytes) } } }))
      let opened = ''
      expect(await openVerifiedPdf(root, state, 'sample-paper', async (file: string) => { opened = file; return '' })).toEqual({ ok: true })
      expect(await readFile(opened)).toEqual(bytes)
      await writeFile(pdf, minimalPdf(['Clinic letter']))
      let called = false
      const changed = await openVerifiedPdf(root, state, 'sample-paper', async () => { called = true; return '' })
      expect(changed.ok).toBe(false)
      expect(changed.message).toMatch(/changed/)
      expect(called).toBe(false)
      const old = new Date(Date.now() - 25 * 60 * 60_000)
      await utimes(path.dirname(opened), old, old)
      await removeOldOpenedPdfs(state)
      await expect(readFile(opened)).rejects.toThrow()
    } finally { await rm(dir, { recursive: true, force: true }) }
  })
})
