import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { POST } from '../../app/api/crossref/route'
import { getCrossrefCandidate, type CrossrefCandidate } from './crossref'

const root = '/example/profile'
const entry = 'a'.repeat(64)
const sourceSha256 = 'b'.repeat(64)
const ref = { id: entry, sourceSha256, text: '[1] Local citation context', status: 'needs-matching' }
const fields = { entry, sourceSha256, title: 'Field sampling', author: 'Lee', year: '2026' }
const work = {
  DOI: '10.9999/ONE',
  title: ['Field sampling'],
  author: [{ given: 'Sam', family: 'Lee' }, { name: 'Field Group' }],
  issued: { 'date-parts': [[2026, 1]] },
  'container-title': ['Methods'],
  abstract: 'Private metadata',
}
const provider = vi.fn<typeof fetch>()
vi.mock('./reference-trails', () => ({
  readTrails: async () => ({ trails: [{ entries: [ref] }] }),
}))
let now = Date.now()
beforeEach(() => {
  vi.stubEnv('HYPOTHESIS_ROOT', root)
  vi.stubGlobal('fetch', provider.mockReset())
  vi.useFakeTimers()
  now += 3600_000
  vi.setSystemTime(now)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

function post(overrides = {}, site = 'same-origin') {
  return POST(
    new Request('http://localhost/api/crossref', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': site },
      body: JSON.stringify({ ...fields, ...overrides }),
    }),
  )
}
const works = (...items: unknown[]) => Response.json({ message: { items } })

it('sends only edited bibliographic fields and binds each similar candidate to its source for 15 minutes', async () => {
  provider.mockResolvedValue(
    works(
      { ...work, type: 'posted-content' },
      { ...work, DOI: '10.9999/TWO', relation: { 'has-preprint': [{}] }, 'updated-by': [{ type: 'retraction' }] },
      { ...work, DOI: '10.9999/three', 'update-to': [{ type: 'retraction' }] },
      work,
    ),
  )
  const { items }: { items: CrossrefCandidate[] } = await (await post()).json()
  expect(provider).toHaveBeenCalledTimes(1)
  const [input, init] = provider.mock.calls[0]
  expect(String(input)).toBe('https://api.crossref.org/works?query.bibliographic=Field+sampling+Lee+2026&rows=5')
  expect(init).toMatchObject({ cache: 'no-store', credentials: 'omit', redirect: 'error' })
  expect(items).toHaveLength(3)
  expect(items[0]).toEqual({
    key: expect.any(String),
    doi: '10.9999/one',
    title: fields.title,
    authors: 'Sam Lee, Field Group',
    year: '2026',
    venue: 'Methods',
    warnings: [expect.stringMatching(/preprint/)],
  })
  expect(items[1].warnings).toEqual([expect.stringMatching(/version/), expect.stringMatching(/retraction/)])
  expect(items[2].warnings).toEqual([expect.stringMatching(/retraction notice/)])
  const { key } = items[1]
  expect(getCrossrefCandidate(root, entry, sourceSha256, key)).toEqual(items[1])
  expect(getCrossrefCandidate('other', entry, sourceSha256, key)).toBeUndefined()
  expect(getCrossrefCandidate(root, 'other', sourceSha256, key)).toBeUndefined()
  expect(getCrossrefCandidate(root, entry, 'other', key)).toBeUndefined()
  expect(getCrossrefCandidate(root, entry, sourceSha256, 'forged')).toBeUndefined()
  vi.advanceTimersByTime(15 * 60_000)
  expect(getCrossrefCandidate(root, entry, sourceSha256, key)).toBeUndefined()
})

it('rejects unsafe input, changed entries and disputed identifiers before contacting Crossref', async () => {
  expect((await post({}, 'cross-site')).status).toBe(403)
  for (const input of [
    { title: 'MRN%252012345' },
    { author: 'clinic letter' },
    { year: '20022' },
    { notes: 'private' },
  ])
    expect((await post(input)).status).toBe(400)
  expect((await post({ sourceSha256: entry })).status).toBe(409)
  expect((await post({ entry: sourceSha256 })).status).toBe(409)
  const original = { ...ref }
  try {
    ref.status = 'matched'
    expect((await post()).status).toBe(409)
    ref.status = 'needs-matching'
    ref.text = 'doi:10.9999/a doi:10.9999/b'
    expect((await post()).status).toBe(409)
  } finally {
    Object.assign(ref, original)
  }
  expect(provider).not.toHaveBeenCalled()
})

it('filters unsafe and malformed results, limits repeated searches and hides provider errors', async () => {
  provider
    .mockResolvedValueOnce(works({ ...work, DOI: 'bad' }, { ...work, title: ['clinic%20letter'] }))
    .mockRejectedValueOnce(Error('sensitive details'))
  expect(await (await post()).json()).toMatchObject({ items: [], message: expect.stringMatching(/No DOI/) })
  const retry = post()
  await vi.advanceTimersByTimeAsync(999)
  expect(provider).toHaveBeenCalledTimes(1)
  expect(await (await post()).json()).toMatchObject({ items: [], message: expect.stringMatching(/busy/) })
  await vi.advanceTimersByTimeAsync(1)
  expect(await (await retry).json()).toEqual({ items: [], message: 'Crossref search failed. Try again later.' })
  expect(provider).toHaveBeenCalledTimes(2)
})
