// Populate the same isolated library and service profile used by npm run dev.
import { cp, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ingestPath } from '../../src/core/library'
import { loadIndexStatus } from '../../src/core/store'

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const home = path.resolve(process.env.HYPOTHESIS_TEST_HOME || process.env.HYPOTHESIS_DEV_HOME || path.join(source, 'library/desktop-dev'))
const root = path.join(home, 'Hypothesis Library')
const state = path.join(home, 'Profile/services')
Object.assign(process.env, {
  HYPOTHESIS_ROOT: root,
  HYPOTHESIS_STATE_DIR: state,
  HYPOTHESIS_LAYOUT_DIR: path.join(source, 'tools'),
  HYPOTHESIS_LAYOUT_PYTHON: path.join(source, 'tools/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'),
  QMD_CONFIG_DIR: path.join(state, 'config'),
  XDG_CACHE_HOME: path.join(state, 'cache'),
})

async function main() {
  await Promise.all([state, ...['Papers', 'library', 'content/references', 'content/notes', 'content/projects'].map(name => path.join(root, name))]
    .map(dir => mkdir(dir, { recursive: true, mode: 0o700 })))
  await cp(path.join(source, 'content/handbook'), path.join(root, 'content/handbook'), { recursive: true, force: false })
  console.log(`Development library: ${root}`)
  for (const file of ['frontiers-asymmetric-graves-2020.pdf', 'plos-homeostasis-2017.pdf', 'arxiv-hp-curves-2026.pdf', 'mdpi-thyroid-eye-2024.pdf']) {
    const receipts = await ingestPath(root, path.join(source, 'examples/pdfs', file))
    for (const receipt of receipts) {
      console.log(`${file}: ${receipt.decision}${receipt.decision === 'study' ? '' : ` — ${receipt.detail}`}`)
      if (!['study', 'unchanged'].includes(receipt.decision)) process.exitCode = 1
    }
  }
  const index = await loadIndexStatus(root)
  console.log(index.ok ? `Search index ready: ${index.documents} studies.` : `Search index: ${index.detail || 'not built yet'}`)
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
