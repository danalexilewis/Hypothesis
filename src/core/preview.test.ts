import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PdfPreviews } from './preview'

const folders: string[] = []
afterEach(async () => { await Promise.all(folders.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))) })
async function candidate(content: string) {
  const dir = await mkdtemp(path.join(tmpdir(), 'preview-test-'))
  folders.push(dir)
  const file = path.join(dir, 'candidate.pdf')
  await writeFile(file, content)
  return file
}
const extractor = async (bytes: Buffer) => ({ info: 'Title: Synthetic study\nPages: 2\n', text: bytes.toString() })
const study = `Abstract\n${'Synthetic research findings support a careful investigation. '.repeat(3)}\nIntroduction\nFurther research.\fSecond page of the study.`

describe('local PDF preview', () => {
  it('refuses clinical data on a later page without revealing metadata', async () => {
    const file = await candidate(`${study}\nMRN: ABC123`)
    const result = await new PdfPreviews(extractor).preview(file)
    expect(result.status).toBe('refused')
    expect(JSON.stringify(result)).not.toContain('Synthetic')
    expect(JSON.stringify(result)).not.toContain('ABC123')
  })
  it('rejects replacement after preview and does not import', async () => {
    const file = await candidate(study)
    const previews = new PdfPreviews(extractor)
    const preview = await previews.preview(file)
    if (preview.status !== 'ready') throw new Error('Expected preview')
    await writeFile(file, `${study} changed`)
    let called = false
    const result = await previews.approve(preview.token, async () => { called = true })
    expect(result.status).toBe('changed')
    expect(called).toBe(false)
  })
  it('passes the exact approved bytes to import once', async () => {
    const file = await candidate(study)
    const previews = new PdfPreviews(extractor)
    const preview = await previews.preview(file)
    if (preview.status !== 'ready') throw new Error('Expected preview')
    expect(preview.abstract).toContain('Synthetic research')
    const expected = await readFile(file)
    const result = await previews.approve(preview.token, async (bytes) => {
      await writeFile(file, 'replacement')
      expect(bytes.equals(expected)).toBe(true)
      return 'imported'
    })
    expect(result).toEqual({ status: 'approved', result: 'imported' })
    expect((await previews.approve(preview.token, async () => 'again')).status).toBe('expired')
  })
})

function syntheticPdf(secondPage: string): Buffer {
  const content = (text: string) => `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  const first = content('Abstract Synthetic study results show a useful and careful research finding over time.')
  const second = content(secondPage)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${first.length} >>\nstream\n${first}\nendstream`,
    `<< /Length ${second.length} >>\nstream\n${second}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf)
}

it('screens every page of real synthetic PDF bytes with Poppler', async () => {
  const file = await candidate('')
  await writeFile(file, syntheticPdf('Patient MRN ABC123'))
  expect((await new PdfPreviews().preview(file)).status).toBe('refused')
  await writeFile(file, syntheticPdf('Additional research evidence on the second page of this scientific study.'))
  const previews = new PdfPreviews()
  const preview = await previews.preview(file)
  expect(preview.status).toBe('ready')
  if (preview.status !== 'ready') return
  expect((await previews.approve(preview.token, async (bytes) => bytes.length)).status).toBe('approved')
})

it('rejects oversized candidates before extracting them', async () => {
  const file = await candidate('')
  const { truncate } = await import('node:fs/promises')
  await truncate(file, 100 * 1024 * 1024 + 1)
  let extracted = false
  const previews = new PdfPreviews(async () => { extracted = true; return { text: '', info: '' } })
  expect((await previews.preview(file)).status).toBe('error')
  expect(extracted).toBe(false)
})
