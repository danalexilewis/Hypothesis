import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { doctor } from './doctor'

const old = { ...process.env }
let root = ''
afterEach(async () => { process.env = { ...old }; if (root) await rm(root, { recursive: true, force: true }) })

describe('doctor', () => {
  it('reports missing tools and index without creating library files', async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'hypothesis-doctor-'))
    process.env.HYPOTHESIS_QMD_CLI = path.join(root, 'missing-qmd')
    process.env.HYPOTHESIS_LAYOUT_PYTHON = path.join(root, 'missing-python')
    const checks = await doctor(root)
    expect(checks.find(c => c.name === 'QMD')?.state).toBe('broken') // Node starts, but the entry is absent
    expect(checks.find(c => c.name === 'Layout Python/PyMuPDF')?.state).toBe('missing')
    expect(checks.find(c => c.name === 'Index')?.state).toBe('missing')
    await expect(readFile(path.join(root, 'library/index-status.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
  it('does not call an unreadable or malformed status healthy', async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'hypothesis-doctor-'))
    await mkdir(path.join(root, 'library'))
    const file = path.join(root, 'library/index-status.json')
    await writeFile(file, '{invalid')
    expect((await doctor(root)).find(c => c.name === 'Index')?.state).toBe('unknown')
    expect(await readFile(file, 'utf8')).toBe('{invalid')
  })
})
