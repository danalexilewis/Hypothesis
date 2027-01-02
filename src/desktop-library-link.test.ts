import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { libraryUrl } from '../tools/desktop/research/library-url.cjs'

const { registerLibraryLink } = createRequire(import.meta.url)('../tools/desktop/research/library-link.cjs')

it('accepts simple HTTPS library homepages', () => {
  expect(libraryUrl(' https://LIBRARY.example.edu ')).toBe('https://library.example.edu/')
  const homepage = 'https://www.example.ac.nz/en/library.html'
  expect(libraryUrl(homepage)).toBe(homepage)
})

it.each([
  'http://library.example.edu',
  'https://user:key@library.example.edu',
  'https://library.example.edu/?key=private',
  'https://library.example.edu/#private',
  'https://library.example.edu/session/key',
  'https://library.example.edu/login',
  'https://library.example.edu/%61bc',
  'https://library.example.edu:443/',
  'https://localhost',
  'https://library.local',
  'https://127.0.0.1',
  'https://[::1]',
  'https://library.example.edu/10.1234/example',
  'file:///home',
  'javascript:alert(1)',
])('rejects unsuitable library URL %s', (input) => {
  expect(libraryUrl(input)).toBeNull()
})

it('persists across desktop restarts, checks the caller and validates both reads and writes', () => {
  const state = mkdtempSync(join(tmpdir(), 'library-link-'))
  const settings = { senderFrame: { url: 'http://localhost/hypothesis/settings?view=research' } }
  const graph = { senderFrame: { url: 'http://localhost/hypothesis/graph?view=references' } }
  function start() {
    const handle = vi.fn()
    registerLibraryLink({
      ipcMain: { handle },
      state,
      trusted: (event: unknown) => event === settings || event === graph,
    })
    return handle.mock.calls[0][1]
  }
  try {
    const update = start()
    const url = 'https://library.example.edu/'
    expect(update(settings, 'read')).toBeNull()
    expect(update(settings, 'save', url)).toBe(url)
    const again = start()
    expect(() => again('other', 'read')).toThrow()
    expect(() => again('other', 'forget')).toThrow()
    expect(() => again(settings, 'save', url + '?token=private')).toThrow()
    expect(again(graph, 'read')).toBe(url)
    expect(() => again(graph, 'save', url)).toThrow()
    expect(() => again(graph, 'forget')).toThrow()
    writeFileSync(join(state, 'university-library.txt'), url + '#secret')
    expect(again(settings, 'read')).toBeNull()
    again(settings, 'save', url)
    again(settings, 'forget')
    expect(start()(settings, 'read')).toBeNull()
  } finally {
    rmSync(state, { recursive: true, force: true })
  }
})
