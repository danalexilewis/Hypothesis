import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { minimalPdf } from './pdf-fixture'
import { PdfPreviews } from './preview'
import { downloadFolder, downloadSignature, listDownloads, setDownloadFolder } from './download-folder'
import { sha256 } from './paths'

describe('chosen downloads folder', () => {
  it('shows only screened PDFs and detects folder changes without revealing unsafe names or text', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-downloads-'))
    try {
      vi.stubEnv('HYPOTHESIS_STATE_DIR', path.join(root, 'state'))
      const folder = path.join(root, 'Papers')
      await mkdir(folder)
      const study = minimalPdf(['Synthetic research has enough text for a useful published study.'], 'A synthetic study')
      await writeFile(path.join(folder, 'study.pdf'), study)
      await writeFile(path.join(folder, 'private-name.pdf'), minimalPdf(['Clinic letter', 'Patient MRN ABC123'], 'Private title'))
      await writeFile(path.join(folder, 'unfinished.pdf.part'), 'incomplete')
      const before = await downloadSignature(root)
      const result = await listDownloads(root, new PdfPreviews())
      expect(result.candidates.map(item => item.title)).toEqual(['A synthetic study'])
      expect(result.unavailable).toBe(1)
      expect(JSON.stringify(result)).not.toMatch(/private-name|Private title|ABC123|Clinic letter/)
      expect(result.signature).toBe(before)
      await mkdir(path.join(root, 'library'))
      await writeFile(path.join(root, 'library/manifest.json'), JSON.stringify({ version: 1, documents: { study: { sourceSha256: sha256(study) } } }))
      expect((await listDownloads(root, new PdfPreviews())).candidates).toHaveLength(0)
      await writeFile(path.join(folder, 'another.pdf'), minimalPdf(['Another synthetic paper with enough text to pass a basic study check.']))
      expect(await downloadSignature(root)).not.toBe(before)
      const replacement = path.join(root, 'Downloads')
      await mkdir(replacement)
      await setDownloadFolder(root, replacement)
      expect(await downloadFolder(root)).toBe(replacement)
      await expect(setDownloadFolder(root, 'relative-path')).rejects.toThrow()
    } finally { vi.unstubAllEnvs(); await rm(root, { force: true, recursive: true }) }
  })
})
