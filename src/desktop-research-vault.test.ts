import { createRequire } from 'node:module'
import { mkdtemp, readFile, readdir, rm, stat, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { createVault } = createRequire(import.meta.url)('../tools/desktop/research/vault.cjs')
let root: string
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'research-vault-'))
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function fixture() {
  const safeStorage = {
    isAsyncEncryptionAvailable: vi.fn(async () => true),
    getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
    encryptStringAsync: vi.fn(async (s: string) => Buffer.from(s).reverse()),
    decryptStringAsync: vi.fn(async (b: Buffer) => ({ result: b.reverse().toString() })),
  }
  const test = vi.fn(async (_provider: string, _value: string) => {})
  const open = (profile = 'one') => createVault({ safeStorage, test, dir: path.join(root, profile) })
  return { open, safeStorage, test }
}

it('keeps per-profile encrypted records across restarts without contacting providers', async () => {
  const { open, test, safeStorage } = fixture()
  const vault = open()
  expect(safeStorage.isAsyncEncryptionAvailable).not.toHaveBeenCalled()
  await vault.save('openalex', 'synthetic-marker-key')
  await vault.save('unpaywall', 'synthetic-marker@example.org')
  expect(test).toHaveBeenCalledWith('openalex', 'synthetic-marker-key')
  const dir = path.join(root, 'one')
  for (const name of await readdir(dir)) {
    const filename = path.join(dir, name)
    expect((await readFile(filename)).includes('synthetic-marker')).toBe(false)
    if (process.platform !== 'win32') expect((await stat(filename)).mode & 0o077).toBe(0)
  }
  expect(await open().status()).toEqual({ openalex: 'ready', unpaywall: 'ready', canSave: true })
  expect(await open('two').status()).toEqual({ openalex: 'missing', unpaywall: 'missing', canSave: true })
  expect(await open().read('openalex')).toBe('synthetic-marker-key')
  expect(await open().read('unpaywall')).toBe('synthetic-marker@example.org')
  expect(test).toHaveBeenCalledTimes(2)
})

it('redacts failures and keeps a working connection until replacement succeeds', async () => {
  const { open, test, safeStorage } = fixture()
  const vault = open()
  await vault.save('openalex', 'old')
  test.mockRejectedValueOnce(new Error('synthetic-marker'))
  await expect(vault.save('openalex', 'synthetic-marker')).rejects.toThrow(
    /^Connection test failed\. Check your details and try again later\.$/,
  )
  safeStorage.encryptStringAsync.mockRejectedValueOnce(new Error('synthetic-marker'))
  await expect(vault.save('openalex', 'synthetic-marker')).rejects.toThrow(/^Could not save to secure storage\.$/)
  expect(await open().read('openalex')).toBe('old')
  await vault.save('openalex', 'new')
  expect(await open().read('openalex')).toBe('new')
  await Promise.all([vault.save('openalex', 'other'), vault.forget('openalex')])
  expect(await open().read('openalex')).toBeUndefined()
  expect(await readdir(path.join(root, 'one'))).toEqual([])
})

it('preserves unreadable records and never sends a credential to a different provider', async () => {
  const { open, safeStorage } = fixture()
  const vault = open()
  await vault.save('unpaywall', 'example@example.org')
  await copyFile(path.join(root, 'one/unpaywall.enc'), path.join(root, 'one/openalex.enc'))
  expect(await vault.read('openalex')).toBeUndefined()
  const decrypt = safeStorage.decryptStringAsync.getMockImplementation()!
  safeStorage.decryptStringAsync.mockRejectedValue(new Error('locked'))
  expect(await vault.status()).toMatchObject({ unpaywall: 'locked' })
  await expect(vault.save('unpaywall', 'other@example.org')).rejects.toThrow('Unlock')
  safeStorage.decryptStringAsync.mockImplementation(decrypt)
  expect(await vault.read('unpaywall')).toBe('example@example.org')
})

it.each(['basic_text', 'unknown', 'unavailable'])('disables saves for %s and permits disconnect', async (backend) => {
  const { open, safeStorage, test } = fixture()
  const vault = open()
  await vault.save('openalex', 'key')
  safeStorage.getSelectedStorageBackend.mockReturnValue(backend)
  safeStorage.isAsyncEncryptionAvailable.mockResolvedValue(backend !== 'unavailable')
  expect(await vault.status()).toEqual({ openalex: 'locked', unpaywall: 'missing', canSave: false })
  expect(await vault.read('openalex')).toBeUndefined()
  await expect(vault.save('unpaywall', 'new@example.org')).rejects.toThrow('Unlock')
  expect(test).toHaveBeenCalledTimes(1)
  await vault.forget('openalex')
  expect(await open().status()).toMatchObject({ openalex: 'missing' })
})

it('refuses unknown providers and invalid input before a test', async () => {
  const { open, test } = fixture()
  await expect(open().save('../other', 'key')).rejects.toThrow('Unknown')
  await expect(open().save('unpaywall', 'invalid')).rejects.toThrow('email')
  await expect(open().save('openalex', '  ')).rejects.toThrow('key')
  expect(test).not.toHaveBeenCalled()
})
