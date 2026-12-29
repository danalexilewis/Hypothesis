import { afterEach, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fingerprintContent, saveIndexStatus } from './core/store'
import { hypothesisClient } from './client'

vi.mock('./core/qmd', async (original) => ({ ...await original<typeof import('./core/qmd')>(), qmdAvailable: async () => true }))
let root = ''
const previous = process.env.HYPOTHESIS_STATE_DIR
afterEach(async () => {
  if (previous === undefined) delete process.env.HYPOTHESIS_STATE_DIR
  else process.env.HYPOTHESIS_STATE_DIR = previous
  if (root) await rm(root, { recursive: true, force: true })
})

it('reports a missing index as unhealthy without recreating it', async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hypothesis-status-'))
  const state = path.join(root, 'state')
  process.env.HYPOTHESIS_STATE_DIR = state
  await mkdir(path.join(state, 'config'), { recursive: true })
  await mkdir(path.join(state, 'cache/qmd'), { recursive: true })
  await writeFile(path.join(state, 'config/hypothesis.yml'), '')
  await writeFile(path.join(state, 'cache/qmd/hypothesis.sqlite'), '')
  await saveIndexStatus(root, { lastIndexedAt: '2026-01-01', fingerprint: await fingerprintContent(root), documents: 0, engine: 'qmd', index: 'hypothesis', reason: 'manual', ok: true, detail: null })
  expect((await hypothesisClient(root).status({}))._unsafeUnwrap().indexOk).toBe(true)
  await rm(path.join(state, 'cache/qmd/hypothesis.sqlite'))
  expect((await hypothesisClient(root).status({}))._unsafeUnwrap().indexOk).toBe(false)
})
