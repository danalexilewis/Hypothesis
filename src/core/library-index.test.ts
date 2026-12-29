import { beforeEach, expect, it, vi } from 'vitest'
import type { IndexStatus } from './types'

const state = vi.hoisted(() => ({
  fingerprints: new Map<string, string>(),
  statuses: new Map<string, IndexStatus>(),
  update: vi.fn<(root: string) => Promise<void>>(),
}))

vi.mock('./qmd', () => ({ qmdAvailable: async () => true, qmdUpdate: state.update }))
vi.mock('./store', async (original) => ({
  ...await original<typeof import('./store')>(),
  fingerprintContent: async (root: string) => state.fingerprints.get(root) ?? '',
  loadIndexStatus: async (root: string) => state.statuses.get(root) ?? { lastIndexedAt: null, fingerprint: null, documents: 0, engine: 'qmd', index: 'hypothesis', reason: null, ok: false, detail: null },
  saveIndexStatus: async (root: string, status: IndexStatus) => { state.statuses.set(root, status) },
  loadManifest: async () => ({ version: 1, documents: {} }),
  buildGraph: async () => ({}),
}))

import { reindex } from './library'

beforeEach(() => {
  state.fingerprints.clear()
  state.statuses.clear()
  state.update.mockReset()
  state.update.mockResolvedValue(undefined)
})

it('coalesces a concurrent rebuild and retries if content changes during it', async () => {
  const root = '/tmp/hypothesis-index-a'
  state.fingerprints.set(root, 'before')
  let release!: () => void
  let started!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const updating = new Promise<void>(resolve => { started = resolve })
  state.update.mockImplementationOnce(async () => { started(); await waiting })
  const first = reindex(root, 'load')
  await updating
  state.fingerprints.set(root, 'after')
  const second = reindex(root, 'import')
  release()
  const [a, b] = await Promise.all([first, second])
  expect(state.update).toHaveBeenCalledTimes(2)
  expect(a).toMatchObject({ ok: true, fingerprint: 'after' })
  expect(b).toEqual(a)
  expect(state.statuses.get(root)).toMatchObject({ ok: true, fingerprint: 'after' })
})

it('serializes different libraries instead of returning one library’s result to another', async () => {
  const a = '/tmp/hypothesis-index-a', b = '/tmp/hypothesis-index-b'
  state.fingerprints.set(a, 'a'); state.fingerprints.set(b, 'b')
  let release!: () => void
  let started!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const updating = new Promise<void>(resolve => { started = resolve })
  state.update.mockImplementation(async root => { if (root === a) { started(); await waiting } })
  const first = reindex(a, 'load')
  await updating
  const second = reindex(b, 'load')
  expect(state.update).toHaveBeenCalledTimes(1)
  release()
  const [resultA, resultB] = await Promise.all([first, second])
  expect(state.update.mock.calls.map(([root]) => root)).toEqual([a, b])
  expect(resultA.fingerprint).toBe('a')
  expect(resultB.fingerprint).toBe('b')
})

it('reports an incomplete index rather than looping if the library keeps changing', async () => {
  const root = '/tmp/hypothesis-index-changing'
  let revision = 0
  state.fingerprints.set(root, String(revision))
  state.update.mockImplementation(async () => { state.fingerprints.set(root, String(++revision)) })
  const result = await reindex(root, 'load')
  expect(state.update).toHaveBeenCalledTimes(3)
  expect(result.ok).toBe(false)
  expect(result.detail).toMatch(/changed while search was updating/i)
  expect(state.statuses.get(root)).toEqual(result)
})
