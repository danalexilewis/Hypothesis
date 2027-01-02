const { randomUUID } = require('node:crypto')
const providers = ['openalex', 'unpaywall']
const unavailable = { status: 'error', message: 'This copy is unavailable. Search again or choose a local PDF.' }

function backendRequest(backend, data) {
  return new Promise((resolve) => {
    const requestId = randomUUID()
    const timer = setTimeout(
      () => finish({ ...unavailable, message: 'No response from the library. Check your library before retrying.' }),
      180000,
    )
    function finish(result) {
      clearTimeout(timer)
      backend.off('message', receive)
      resolve(result)
    }
    function receive(message) {
      if (message?.type === 'research-pdf-result' && message.requestId === requestId) finish(message.result)
    }
    backend.on('message', receive)
    try {
      if (data.bytes) data = { ...data, bytes: data.bytes.toString('base64') }
      backend.send({ type: 'research-pdf', requestId, ...data }, (error) => {
        if (error) finish(unavailable)
      })
    } catch {
      finish(unavailable)
    }
  })
}

function createBridge({ vault, adapters, request }) {
  const selections = new Map()
  let generation = 0
  async function settings(action, provider, value) {
    let error
    if (action !== 'status') {
      if (!providers.includes(provider)) throw Error('Unknown provider')
      try {
        if (action === 'save' && typeof value === 'string' && value.length <= 1024) await vault.save(provider, value)
        else if (action === 'forget') await vault.forget(provider)
        else throw Error('Invalid setting')
        generation++
        selections.clear()
      } catch {
        error =
          action === 'forget'
            ? 'Could not remove the connection. Check your secure storage.'
            : 'Could not verify and save this connection. Check the details, provider access and secure storage.'
      }
    }
    return { status: await vault.status(), error }
  }
  async function lookup(input, sources) {
    const fail = (message) => ({ copies: [], errors: [message] })
    const { doi, pmid } = input ?? {}
    if (
      !Array.isArray(sources) ||
      !sources.length ||
      sources.some((p) => !providers.includes(p)) ||
      (!doi && !pmid) ||
      (doi !== undefined && (typeof doi !== 'string' || doi.length > 512)) ||
      (pmid !== undefined && (typeof pmid !== 'string' || !/^\d{1,12}$/.test(pmid)))
    )
      return fail('Choose a valid reference.')
    const start = generation
    const valid = await request({ action: 'validate', doi, pmid })
    if (valid.status !== 'valid') return fail('This reference could not be verified. Refresh the list.')
    const credentials = {}
    const errors = []
    for (const name of providers.filter((p) => sources.includes(p))) {
      const value = await vault.read(name)
      if (value) credentials[name] = value
      else errors.push((name === 'openalex' ? 'OpenAlex' : 'Unpaywall') + ' needs attention in Settings.')
    }
    if (!Object.keys(credentials).length) return { copies: [], errors }
    const result = await adapters.lookup({ doi, pmid }, credentials)
    if (start !== generation) return fail('Connections changed. Search again.')
    const copies = []
    for (const [id, item] of selections) if (item.expires < Date.now()) selections.delete(id)
    for (const copy of result.copies.slice(0, 30)) {
      const { host, version, license, provider, landing, downloadable, metered } = copy
      const id = randomUUID()
      const metadata = { host, version, license, provider, landing }
      if (downloadable) {
        if (selections.size >= 120) selections.delete(selections.keys().next().value)
        selections.set(id, { copy, metadata: { ...metadata, doi, pmid }, expires: Date.now() + 900000 })
      }
      copies.push({ ...metadata, id, downloadable, metered })
    }
    return { copies, errors: [...errors, ...result.errors] }
  }
  async function pdf(action, id) {
    if (typeof id !== 'string' || !id || id.length > 200) return unavailable
    if (action === 'approve' || action === 'discard') return request({ action, token: id })
    const selected = selections.get(id)
    if (action !== 'preview' || !selected || selected.expires < Date.now()) return unavailable
    const { copy, metadata } = selected
    const secret = await vault.read(copy.provider)
    if (!secret || !selections.has(id)) return unavailable
    const bytes = await adapters.download(copy, { [copy.provider]: secret })
    if (!selections.has(id)) return unavailable
    return request({ action, bytes, copy: metadata })
  }
  return { settings, lookup, pdf }
}

function registerResearch({ ipcMain, backend, trusted, safeStorage, dir }) {
  const adapters = require('./providers.cjs')
  const vault = require('./vault.cjs').createVault({ dir, safeStorage, test: adapters.test })
  const api = createBridge({ vault, adapters, request: (data) => backendRequest(backend, data) })
  for (const method of ['settings', 'lookup', 'pdf']) {
    ipcMain.handle('hypothesis:research-' + method, async (event, ...args) => {
      try {
        if (!trusted(event)) throw Error()
        if (method === 'settings' && args[0] !== 'status') {
          const url = new URL(event.senderFrame.url)
          if (!/\/settings\/?$/.test(url.pathname) || url.searchParams.get('view') !== 'research') throw Error()
        }
        return await api[method](...args)
      } catch {
        if (method === 'pdf') return unavailable
        if (method === 'lookup') return { copies: [], errors: ['Could not search saved sources. Try again.'] }
        return {
          status: { openalex: 'locked', unpaywall: 'locked', canSave: false },
          error: 'Research settings unavailable.',
        }
      }
    })
  }
}
module.exports = { createBridge, registerResearch }
