const { randomUUID } = require('node:crypto')
const { mkdir, readFile, rename, rm, writeFile } = require('node:fs/promises')
const path = require('node:path')

function checkProvider(provider) {
  if (provider !== 'openalex' && provider !== 'unpaywall') throw new Error('Unknown research source.')
}

function valid(provider, value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 512 &&
    !/[\s\x00-\x1f\x7f]/.test(value) &&
    (provider === 'openalex' ? /^[A-Za-z0-9._~-]+$/.test(value) : /^[^@]+@[^@]+\.[^@]+$/.test(value))
  )
}

// Only the desktop main process holds this object. No startup reads or cached credentials.
function createVault({ safeStorage, dir, test }) {
  async function protectedStorage() {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
      const backend = safeStorage.getSelectedStorageBackend?.()
      if (backend === 'basic_text' || backend === 'unknown') return false
      return process.platform !== 'linux' || Boolean(backend)
    } catch {
      return false
    }
  }

  function file(provider) {
    checkProvider(provider)
    return path.join(dir, provider + '.enc')
  }

  async function inspect(provider) {
    const filename = file(provider)
    let bytes
    try {
      bytes = await readFile(filename)
    } catch (error) {
      return { state: error.code === 'ENOENT' ? 'missing' : 'locked' }
    }
    if (await protectedStorage()) {
      try {
        const record = JSON.parse((await safeStorage.decryptStringAsync(bytes)).result)
        if (record.provider === provider && valid(provider, record.value)) {
          return { state: 'ready', value: record.value }
        }
      } catch {
        // Preserve the original record if the keyring is locked or the record is unreadable.
      }
    }
    return { state: 'locked' }
  }

  async function status() {
    const openalex = (await inspect('openalex')).state
    const unpaywall = (await inspect('unpaywall')).state
    return { openalex, unpaywall, canSave: await protectedStorage() }
  }

  async function save(provider, input) {
    const filename = file(provider)
    const value = typeof input === 'string' ? input.trim() : ''
    if (!valid(provider, value))
      throw new Error(provider === 'openalex' ? 'Enter an API key.' : 'Enter a contact email.')
    if (!(await protectedStorage()) || (await inspect(provider)).state === 'locked') {
      throw new Error('Unlock secure storage and try again.')
    }
    try {
      await test(provider, value)
    } catch {
      throw new Error('Connection test failed. Check your details and try again later.')
    }
    const temp = filename + '.' + randomUUID()
    try {
      if (!(await protectedStorage())) throw new Error()
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({ provider, value }))
      await mkdir(dir, { recursive: true, mode: 0o700 })
      await writeFile(temp, encrypted, { mode: 0o600, flag: 'wx' })
      await rename(temp, filename)
    } catch {
      await rm(temp, { force: true }).catch(() => {})
      throw new Error('Could not save to secure storage.')
    }
  }

  async function forget(provider) {
    await rm(file(provider), { force: true }).catch(() => {
      throw new Error('Could not disconnect this source.')
    })
  }

  // A disconnect requested during a connection test must take effect after that test.
  let pending = Promise.resolve()
  function queue(operation) {
    const result = pending.then(operation)
    pending = result.catch(() => {})
    return result
  }
  return {
    status,
    read: async (provider) => (await inspect(provider)).value,
    save: (provider, value) => queue(() => save(provider, value)),
    forget: (provider) => queue(() => forget(provider)),
  }
}

module.exports = { createVault }
