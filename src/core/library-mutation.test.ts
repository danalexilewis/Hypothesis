import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { withLibraryMutation } from './library-mutation'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function rootDir() { const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-lock-')); roots.push(root); return root }

test('serializes overlapping mutations and releases the lock on errors', async () => {
  const root = await rootDir()
  const order: string[] = []
  await Promise.all(Array.from({ length: 8 }, (_, i) => withLibraryMutation(root, async () => {
    order.push(`start${i}`)
    await new Promise(resolve => setTimeout(resolve, 5))
    order.push(`end${i}`)
  })))
  for (let i = 0; i < order.length; i += 2) expect(order[i].slice(5)).toBe(order[i + 1].slice(3))
  await expect(withLibraryMutation(root, async () => { throw new Error('failure') })).rejects.toThrow('failure')
  await expect(withLibraryMutation(root, async () => 42)).resolves.toBe(42)
})

test('serializes separate processes and recovers when a holder is killed', async () => {
  const root = await rootDir()
  const file = path.join(root, 'count')
  await writeFile(file, '0')
  const module = new URL('./library-mutation.ts', import.meta.url).href
  const worker = `import { withLibraryMutation } from ${JSON.stringify(module)}; import { readFile, writeFile } from 'node:fs/promises'; const [root, file] = process.argv.slice(1); await withLibraryMutation(root, async () => { const n = Number(await readFile(file, 'utf8')); await new Promise(r => setTimeout(r, 60)); await writeFile(file, String(n+1)); });`
  const run = () => new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', worker, root, file], { stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''; child.stderr.on('data', data => { errors += data })
    child.on('error', reject); child.on('exit', code => code === 0 ? resolve() : reject(new Error(errors)))
  })
  await Promise.all(Array.from({ length: 5 }, run))
  expect(await readFile(file, 'utf8')).toBe('5')
  const holder = `import { withLibraryMutation } from ${JSON.stringify(module)}; await withLibraryMutation(process.argv[1], async () => { console.log('locked'); await new Promise(() => { setInterval(() => {}, 1000); }); });`
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', holder, root], { stdio: ['ignore', 'pipe', 'pipe'] })
  await new Promise<void>((resolve, reject) => { child.stdout.once('data', () => resolve()); child.once('error', reject); child.once('exit', () => reject(new Error('holder exited'))) })
  child.kill('SIGKILL')
  await new Promise<void>(resolve => child.once('exit', () => resolve()))
  // Advance the abandoned lock beyond the conservative stale window.
  const old = new Date(Date.now() - 2 * 60 * 60_000)
  await utimes(path.join(root, 'library', '.mutation.lock'), old, old)
  await expect(withLibraryMutation(root, async () => 'recovered')).resolves.toBe('recovered')
}, 15000)
