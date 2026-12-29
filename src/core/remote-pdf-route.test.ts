import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({
  items: [] as { key: string; title: string; url: string }[],
  preview: vi.fn(async () => ({ status: 'ready', token: 'a'.repeat(64), title: 'Screened', abstract: null, pages: 2 })),
  approve: vi.fn(async (_token: string, callback: (bytes: Buffer) => Promise<unknown>) => ({ status: 'approved', result: await callback(Buffer.from('screened')) })),
  ingest: vi.fn(async () => ({ decision: 'study', id: 'paper' })),
  change: vi.fn(async () => {}),
}))
vi.mock('./remote-pdf', () => ({ RemotePapers: class { preview = mocks.preview; approve = mocks.approve } }))
vi.mock('./approved-import', () => ({ ingestApprovedPdf: mocks.ingest }))
vi.mock('./discoveries', () => ({ readDiscoveries: async () => ({ items: mocks.items }), changeDiscovery: mocks.change }))
import { POST } from '../../app/api/remote-pdf/route'
const key = 'b'.repeat(64)
const url = 'https://pubmed.ncbi.nlm.nih.gov/42/'
const post = (body: object) => POST(new Request('http://localhost/api/remote-pdf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).then((response) => response.json())
beforeEach(() => { mocks.items = [{ key, title: 'A study', url }]; mocks.preview.mockClear(); mocks.approve.mockClear(); mocks.ingest.mockClear(); mocks.change.mockReset() })
describe('remote PDF approval', () => {
  it('binds approved title to a current finding and records review only after import', async () => {
    expect((await post({ action: 'preview', url, discoveryKey: key, approvedTitle: 'A study' })).status).toBe('ready')
    const result = await post({ action: 'approve', token: 'a'.repeat(64), approvedTitle: 'ignored' })
    expect(result.result).toEqual({ decision: 'study', id: 'paper', reviewSaved: true })
    expect(mocks.ingest).toHaveBeenCalledWith(expect.any(String), Buffer.from('screened'), 'A study', { url })
    expect(mocks.change).toHaveBeenCalledWith(expect.any(String), { key, action: 'accept' })
    expect((await post({ action: 'approve', token: 'a'.repeat(64) })).status).toBe('expired')
  })
  it('does not import if a title is unsafe or the finding changed', async () => {
    expect((await post({ action: 'preview', url, approvedTitle: 'Patient MRN ABC123' })).status).toBe('error')
    expect((await post({ action: 'preview', url, discoveryKey: key, approvedTitle: 'A study' })).status).toBe('ready')
    mocks.items[0].title = 'Changed title'
    expect((await post({ action: 'approve', token: 'a'.repeat(64) })).status).toBe('error')
    expect(mocks.ingest).not.toHaveBeenCalled()
    expect(mocks.change).not.toHaveBeenCalled()
  })
  it('reports review save failure separately from a successful import', async () => {
    mocks.change.mockRejectedValueOnce(new Error('disk'))
    await post({ action: 'preview', url, discoveryKey: key, approvedTitle: 'A study' })
    expect((await post({ action: 'approve', token: 'a'.repeat(64) })).result.reviewSaved).toBe(false)
  })
})
