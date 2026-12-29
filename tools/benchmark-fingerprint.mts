// Compare metadata scanning on disposable synthetic notes, not a real library.
import { mkdtemp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fingerprintContent } from '../src/core/store'
import { sha256 } from '../src/core/paths'

const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-fingerprint-bench-'))
const notes = path.join(root, 'content/notes')
const count = 1000, samples = 20
const serial: number[] = [], parallel: number[] = []
const timed = async (fn: () => Promise<unknown>) => { const start = performance.now(); await fn(); return performance.now() - start }
async function serialFingerprint() {
  const names = (await readdir(notes)).sort()
  const parts: string[] = []
  for (const name of names) {
    const file = path.join(notes, name), info = await stat(file)
    parts.push(`${path.relative(root, file)}\0${info.size}\0${info.mtimeMs}\0${info.ctimeMs}`)
  }
  return sha256(parts.join('\n'))
}
function percentile(values: number[], rank: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(rank * sorted.length) - 1)] * 100) / 100
}
try {
  await mkdir(notes, { recursive: true })
  for (let index = 0; index < count; index += 50) {
    await Promise.all(Array.from({ length: Math.min(50, count - index) }, (_, offset) =>
      writeFile(path.join(notes, `note-${String(index + offset).padStart(4, '0')}.md`), `Synthetic research note ${index + offset}.\n`)))
  }
  if (await serialFingerprint() !== await fingerprintContent(root)) throw new Error('Fingerprint implementations disagree')
  for (let sample = 0; sample < samples; sample++) {
    if (sample % 2) { parallel.push(await timed(() => fingerprintContent(root))); serial.push(await timed(serialFingerprint)) }
    else { serial.push(await timed(serialFingerprint)); parallel.push(await timed(() => fingerprintContent(root))) }
  }
  const result = {
    platform: process.platform, architecture: process.arch, runtime: process.version, cpu: cpus()[0]?.model,
    files: count, samples, conditions: 'Warm synthetic notes on a single machine; excludes QMD and UI rendering.',
    serialMs: { p50: percentile(serial, .5), p95: percentile(serial, .95) },
    boundedConcurrentMs: { p50: percentile(parallel, .5), p95: percentile(parallel, .95) },
  }
  const out = path.resolve('library/pr-evidence/performance')
  await mkdir(out, { recursive: true })
  await writeFile(path.join(out, 'fingerprint.json'), JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result))
} finally { await rm(root, { recursive: true, force: true }) }
