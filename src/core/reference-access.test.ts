import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../../app/api/reference-access/route'
import { studyDocument } from './document'
import { withLibraryMutation } from './library-mutation'
import { sha256 } from './paths'
import { changeAccess, clearAccess, readAccess } from './reference-access'
import { readReferenceGraph } from './reference-graph'
import { emptyManifest, saveManifest } from './store'

let root: string
let manifest: ReturnType<typeof emptyManifest>
const file = () => path.join(root, 'library', 'reference-access.json')
const doi = '10.9999/forest'
const workId = 'doi:' + doi
const save = { action: 'save', workId }

async function paper(id: string, text: string) {
  const markdownPath = path.join(root, id + '.md')
  const sourceSha256 = sha256(text)
  const pdfPath = path.join(root, id + '.pdf')
  const method = 'poppler'
  const { markdown } = studyDocument({
    id,
    title: id,
    pdfPath,
    fileName: id + '.pdf',
    sourceSha: sourceSha256,
    bytes: text.length,
    pages: [{ number: 1, text }],
    method,
    poppler: null,
    previous: undefined,
    now: '',
  })
  await writeFile(markdownPath, markdown)
  manifest.documents[id] = { id, title: id, pdfPath, markdownPath, sourceSha256, method, updatedAt: '', version: 1 }
  await saveManifest(root, manifest)
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'reference-access-'))
  vi.stubEnv('HYPOTHESIS_ROOT', root)
  manifest = emptyManifest()
  await paper('citing', 'Visits [1, 2].\nReferences\n[1] Forest. PMID: 123\n[2] Vale. PMID: 456')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await rm(root, { recursive: true, force: true })
})

async function pending() {
  return readAccess(root, (await readReferenceGraph(root)).works)
}

it('keeps one private entry across saves, new DOI aliases, rebuild and removal without network calls', async () => {
  vi.stubGlobal('fetch', vi.fn())
  expect(await pending()).toEqual(new Map())
  const { savedAt } = await changeAccess(root, { action: 'save', workId: 'pmid:123' })
  expect(savedAt).toEqual(expect.any(String))
  await paper('bridge', 'Tree [3].\nReferences\n[3] Forest. DOI: ' + doi + ' PMID: 123')
  expect(await pending()).toEqual(new Map([[workId, savedAt]]))
  expect(await changeAccess(root, save)).toEqual({ ok: true, savedAt })
  expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual({ version: 1, items: [{ workId, savedAt }] })
  const info = await stat(file())
  expect(info.mode & 0o777).toBe(0o600)
  await changeAccess(root, save)
  expect((await stat(file())).ino).toBe(info.ino)
  await rm(path.join(root, 'library', 'reference-graph.json'))
  expect(await pending()).toEqual(new Map([[workId, savedAt]]))
  await changeAccess(root, { action: 'remove', workId: 'pmid:123' })
  expect(await pending()).toEqual(new Map())
  expect(fetch).not.toHaveBeenCalled()
})

it('serializes saves and clears a matching alias under the existing approval lock', async () => {
  await Promise.all(['123', '456'].map((id) => changeAccess(root, { action: 'save', workId: 'pmid:' + id })))
  expect((await pending()).size).toBe(2)
  await paper('bridge', 'Tree [3].\nReferences\n[3] Forest. DOI: ' + doi + ' PMID: 123')
  await paper('target', 'Forest\nDOI: ' + doi)
  await expect(changeAccess(root, save)).rejects.toThrow()
  await withLibraryMutation(root, () => clearAccess(root, { doi }))
  expect(JSON.parse(await readFile(file(), 'utf8')).items).toEqual([
    { workId: 'pmid:456', savedAt: expect.any(String) },
  ])
})

function post(input: unknown, site = 'same-origin', type = 'application/json') {
  return POST(
    new Request('http://localhost/api/reference-access', {
      method: 'POST',
      headers: { 'content-type': type, 'sec-fetch-site': site },
      body: JSON.stringify(input),
    }),
  )
}

it('requires local JSON and rejects arbitrary identifiers and extra fields', async () => {
  const valid = { action: 'save', workId: 'pmid:123' }
  expect((await post(valid, 'cross-site')).status).toBe(403)
  expect((await post(valid, 'same-origin', 'text/plain')).status).toBe(403)
  expect((await post(save)).status).toBe(409)
  expect((await post({ ...valid, question: 'private' })).status).toBe(409)
  await expect(stat(file())).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await (await post(valid)).json()).toEqual({ ok: true, savedAt: expect.any(String) })
  expect(await (await post({ ...valid, action: 'remove' })).json()).toEqual({ ok: true, savedAt: null })
})

it.each(['broken JSON', '{"version":1,"items":[{"workId":"pmid:123","savedAt":"bad"}]}'])(
  'reports damaged data and preserves it through approval for %s',
  async (data) => {
    await writeFile(file(), data)
    await expect(pending()).rejects.toThrow()
    await clearAccess(root, { pmid: '123' })
    const response = await post({ action: 'save', workId: 'pmid:123' })
    expect(response.status).toBe(409)
    expect(await response.text()).not.toContain(data)
    expect(await readFile(file(), 'utf8')).toBe(data)
  },
)

it('rejects disputed DOI and PMID aliases', async () => {
  await paper(
    'conflict',
    'Trees [1, 2].\nReferences\n[1] Forest. DOI: ' + doi + ' PMID: 123\n[2] Vale. DOI: ' + doi + ' PMID: 456',
  )
  for (const id of [workId, 'pmid:123', 'pmid:456']) {
    await expect(changeAccess(root, { action: 'save', workId: id })).rejects.toThrow()
  }
  await expect(stat(file())).rejects.toMatchObject({ code: 'ENOENT' })
})
