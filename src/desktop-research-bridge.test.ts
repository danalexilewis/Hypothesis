import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const { createBridge } = createRequire(import.meta.url)('../tools/desktop/research/bridge.cjs')

function fixture(valid = true) {
  const vault = { read: vi.fn(async () => 'personal-key'), forget: vi.fn(), status: vi.fn() }
  const copy = {
    host: 'content.openalex.org',
    work: 'W1',
    provider: 'openalex',
    version: 'unknown',
    downloadable: true,
    metered: true,
  }
  const adapters = {
    lookup: vi.fn(async () => ({ copies: [copy], errors: [] })),
    download: vi.fn(async () => Buffer.from('fixture')),
  }
  const request = vi.fn(async ({ action }) => ({
    status: action === 'validate' ? (valid ? 'valid' : 'error') : 'ready',
  }))
  const bridge = createBridge({ vault, adapters, request })
  const lookup = () => bridge.lookup({ doi: '10.9999/example' }, ['openalex'])
  return { bridge, vault, request, adapters, lookup }
}

it('requires a verified local reference and a selected source before reading credentials', async () => {
  const { lookup, adapters, vault, bridge } = fixture(false)
  await lookup()
  await bridge.lookup({ doi: '10.9999/example' }, [])
  expect(vault.read).not.toHaveBeenCalled()
  expect(adapters.lookup).not.toHaveBeenCalled()
})

it('keeps provider download details private and invalidates pending selections on disconnect', async () => {
  const { bridge, lookup, request, adapters } = fixture()
  const result = await lookup()
  expect(JSON.stringify(result)).not.toMatch(/personal-key|W1/)
  expect(adapters.download).not.toHaveBeenCalled()
  const id = result.copies[0].id
  await bridge.pdf('preview', id)
  expect(request).toHaveBeenLastCalledWith({
    action: 'preview',
    bytes: Buffer.from('fixture'),
    copy: expect.objectContaining({ doi: '10.9999/example', host: 'content.openalex.org' }),
  })
  await bridge.settings('forget', 'openalex')
  expect((await bridge.pdf('preview', id)).status).toBe('error')
  expect(adapters.download).toHaveBeenCalledTimes(1)
})

it('discards expired selections without spending allowance', async () => {
  vi.useFakeTimers()
  try {
    const { bridge, lookup, adapters } = fixture()
    const id = (await lookup()).copies[0].id
    vi.advanceTimersByTime(16 * 60000)
    expect((await bridge.pdf('preview', id)).status).toBe('error')
    expect(adapters.download).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
