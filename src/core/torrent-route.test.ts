import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  id: 'a'.repeat(48),
  key: 'b'.repeat(64),
  magnet: `magnet:?xt=urn:btih:${'c'.repeat(40)}`,
  start: vi.fn(), status: vi.fn(), preview: vi.fn(), approve: vi.fn(), cancel: vi.fn(),
  findings: vi.fn(), decision: vi.fn(), ingest: vi.fn(),
}))
vi.mock('./torrent-download', () => ({ TorrentDownloads: class {
  start = mocks.start; status = mocks.status; preview = mocks.preview; approve = mocks.approve; cancel = mocks.cancel
} }))
vi.mock('./shared-markdown', () => ({ saveSharedMarkdown: mocks.ingest }))
vi.mock('./discoveries', () => ({ readDiscoveries: mocks.findings, changeDiscovery: mocks.decision }))

import { POST } from '../../app/api/torrent-markdown/route'

function request(body: object, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/torrent-markdown', {
    method: 'POST', headers: { host: 'localhost:3000', origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.start.mockReturnValue({ id: mocks.id })
  mocks.status.mockReturnValue({ status: 'downloading', progress: 0.5 })
  mocks.preview.mockResolvedValue({ status: 'ready', kind: 'paper', title: 'Screened paper', body: 'Full text' })
  mocks.findings.mockResolvedValue({ items: [{ key: mocks.key, url: mocks.magnet, title: 'Selected study' }] })
  mocks.ingest.mockResolvedValue({ decision: 'added', kind: 'paper', id: 'study', title: 'Screened paper', indexUpdated: true })
  mocks.approve.mockImplementation(async (_id, callback) => ({ status: 'approved', result: await callback(Buffer.from('screened bytes'), () => true) }))
  mocks.decision.mockResolvedValue(undefined)
})

it('requires same-origin selection and strips magnet details before starting', async () => {
  expect((await POST(request({ action: 'start', magnet: mocks.magnet }, 'http://other.test'))).status).toBe(403)
  const started = await POST(request({ action: 'start', magnet: `${mocks.magnet}&tr=https%3A%2F%2Ftracker.test%2Fsecret`, discoveryKey: mocks.key, findingTitle: 'Selected study' }))
  expect(await started.json()).toEqual({ status: 'started', id: mocks.id })
  expect(mocks.start).toHaveBeenCalledWith(mocks.magnet)
  expect(await (await POST(request({ action: 'status', id: mocks.id }))).json()).toEqual({ status: 'downloading', progress: 0.5 })
  expect(await (await POST(request({ action: 'preview', id: mocks.id }))).json()).toMatchObject({ status: 'ready', kind: 'paper', title: 'Screened paper', body: 'Full text' })
  expect((await POST(request({ action: 'cancel', id: mocks.id }))).status).toBe(200)
})

it('approves the unchanged Markdown only for the still-selected finding', async () => {
  await POST(request({ action: 'start', magnet: mocks.magnet, discoveryKey: mocks.key, findingTitle: 'Selected study' }))
  const badTitle = await POST(request({ action: 'approve', id: mocks.id, title: 'Changed title' }))
  expect(await badTitle.json()).toMatchObject({ status: 'error', retryable: true })
  expect(mocks.approve).not.toHaveBeenCalled()
  const result = await POST(request({ action: 'approve', id: mocks.id }))
  expect(await result.json()).toMatchObject({ status: 'approved', result: { id: 'study', reviewSaved: true } })
  expect(mocks.ingest).toHaveBeenCalledWith(expect.any(String), Buffer.from('screened bytes'), expect.any(Function))
  expect(mocks.decision).toHaveBeenCalledWith(expect.any(String), { key: mocks.key, action: 'accept' })
  expect((await (await POST(request({ action: 'approve', id: mocks.id, title: 'Again' }))).json()).status).toBe('error')
})

it('does not import if the selected finding changed before approval', async () => {
  await POST(request({ action: 'start', magnet: mocks.magnet, discoveryKey: mocks.key, findingTitle: 'Selected study' }))
  mocks.findings.mockResolvedValue({ items: [] })
  const result = await POST(request({ action: 'approve', id: mocks.id, title: 'Study' }))
  expect(await result.json()).toMatchObject({ status: 'error' })
  expect(mocks.approve).not.toHaveBeenCalled()
  await POST(request({ action: 'cancel', id: mocks.id }))
})
