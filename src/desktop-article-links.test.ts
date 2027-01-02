import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { it, expect, vi } from 'vitest'
const { articleEvents, destination } = createRequire(import.meta.url)('../tools/desktop/article-links.cjs')
it('buffers launch links until ready, then handles macOS and second-instance events', async () => {
  const app = new EventEmitter()
  const link = 'hypothesis://article/pmid/'
  const ready = articleEvents(app, ['executable', link + '1'])
  const handler = vi.fn()
  app.emit('open-url', { preventDefault: vi.fn() }, link + '1')
  app.emit('open-url', { preventDefault: vi.fn() }, link + '2')
  expect(handler).not.toHaveBeenCalled()
  ready(handler)
  app.emit('second-instance', {}, ['--flag', link + '3'])
  app.emit('second-instance', {}, ['https://example.org'])
  await vi.waitFor(() => expect(handler.mock.calls).toEqual([[link + '1'], [link + '2'], [link + '3']]))
})
it('only contacts the authenticated local backend and never navigates to external destinations', async () => {
  const origin = 'http://127.0.0.1:12345'
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ href: '/references/abc#page-2' }))
    .mockResolvedValueOnce(Response.json({ href: 'https://example.org' }))
  const link = 'hypothesis://article/pmid/3'
  expect(await destination(origin, 'key', link, request)).toBe(origin + '/hypothesis/references/abc#page-2')
  expect(request).toHaveBeenCalledWith(
    origin + '/hypothesis/api/links',
    expect.objectContaining({
      headers: expect.objectContaining({ 'x-hypothesis-session': 'key', origin }),
      redirect: 'error',
    }),
  )
  await expect(destination(origin, 'key', link, request)).rejects.toThrow()
})
