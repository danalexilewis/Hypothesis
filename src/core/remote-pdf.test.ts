import { describe, expect, it, vi } from 'vitest'
import { articleIdentifier, fetchPublicPdf, RemotePapers } from './remote-pdf'

function pdf(second: string) {
  const content = (text: string) => `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  const first = content('Abstract Synthetic study results show a useful and careful research finding over time.')
  const next = content(second)
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${first.length} >>\nstream\n${first}\nendstream`, `<< /Length ${next.length} >>\nstream\n${next}\nendstream`]
  let body = '%PDF-1.4\n'; const offsets = [0]
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(body)); body += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(body)
  body += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) body += `${String(offset).padStart(10, '0')} 00000 n \n`
  return Buffer.from(body + `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
}
const list = '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>PMC123.1/PMC123.1.pdf</Key></Contents></ListBucketResult>'
function mock(bytes: Buffer, listing = list) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    expect(init?.redirect).toBe('error')
    if (url.startsWith('https://pmc.ncbi.nlm.nih.gov/tools/idconv/')) return new Response(JSON.stringify({ records: [{ pmcid: 'PMC123' }] }))
    if (url.includes('list-type=2')) return new Response(listing)
    if (url === 'https://pmc-oa-opendata.s3.amazonaws.com/PMC123.1/PMC123.1.pdf') return new Response(new Uint8Array(bytes))
    throw new Error('Unexpected URL: ' + url)
  }) as unknown as typeof fetch
}

describe('public PMC PDF retrieval', () => {
  it('accepts only PMC and PubMed article identifiers, never arbitrary hosts', async () => {
    expect(articleIdentifier('https://pubmed.ncbi.nlm.nih.gov/42/')).toEqual({ kind: 'pubmed', id: '42' })
    expect(articleIdentifier('https://pmc.ncbi.nlm.nih.gov/articles/PMC123/')).toEqual({ kind: 'pmc', id: 'PMC123' })
    for (const input of ['http://127.0.0.1/', 'https://pubmed.ncbi.nlm.nih.gov.evil.test/42/', 'https://evil.test/PMC123', 'https://user@pubmed.ncbi.nlm.nih.gov/42/', 'https://pubmed.ncbi.nlm.nih.gov:444/42/']) expect(articleIdentifier(input)).toBeNull()
    const request = mock(pdf('Normal study text on the second page.'))
    expect(await fetchPublicPdf('https://127.0.0.1/', request)).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })
  it('resolves PubMed through fixed public hosts and refuses ambiguous versions and redirects', async () => {
    const bytes = pdf('Additional study text on the second page.')
    expect(await fetchPublicPdf('https://pubmed.ncbi.nlm.nih.gov/42/', mock(bytes))).toEqual(bytes)
    expect(await fetchPublicPdf('PMC123', mock(bytes, list.replace('</ListBucketResult>', '<Contents><Key>PMC123.2/PMC123.2.pdf</Key></Contents></ListBucketResult>')))).toBeNull()
    const redirect = vi.fn(async () => { throw new Error('redirect blocked') }) as unknown as typeof fetch
    expect(await fetchPublicPdf('PMC123', redirect)).toBeNull()
  })
  it('enforces declared and streamed size limits and rejects non-PDFs', async () => {
    const huge = vi.fn(async () => new Response('x', { headers: { 'content-length': '999999999' } })) as unknown as typeof fetch
    expect(await fetchPublicPdf('PMC123', huge)).toBeNull()
    expect(await fetchPublicPdf('PMC123', mock(Buffer.from('not a PDF')))).toBeNull()
  })
  it('screens every page before exposing text and imports approved bytes only once', async () => {
    const unsafe = new RemotePapers(mock(pdf('Patient MRN ABC123')))
    const refused = await unsafe.preview('PMC123')
    expect(refused.status).toBe('refused')
    expect(JSON.stringify(refused)).not.toContain('ABC123')
    expect(JSON.stringify(refused)).not.toContain('Synthetic')
    const bytes = pdf('Additional research evidence on the second page of this scientific study.')
    const service = new RemotePapers(mock(bytes))
    const preview = await service.preview('PMC123')
    expect(preview.status).toBe('ready')
    if (preview.status !== 'ready') return
    const ingest = vi.fn(async (received: Buffer) => { expect(received).toEqual(bytes); return 'done' })
    expect(await service.approve(preview.token, ingest)).toEqual({ status: 'approved', result: 'done' })
    expect((await service.approve(preview.token, ingest)).status).toBe('expired')
    expect(ingest).toHaveBeenCalledTimes(1)
  })
})
