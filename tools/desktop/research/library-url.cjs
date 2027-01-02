// Shared by the renderer and Electron. Accept public homepages and short,
// readable campus paths, never credentials, queries or deep sign-in links.
function libraryUrl(input) {
  if (typeof input !== 'string' || input.length > 512) return null
  const raw = input.trim()
  if (!/^https:\/\/[a-z0-9.-]+(?:\/[a-z][a-z-]{0,39}(?:\.html?)?){0,6}\/?$/i.test(raw)) return null
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.hostname.length > 253) return null
  const labels = url.hostname.split('.')
  if (labels.length < 2 || !/^[a-z]{2,63}$/.test(labels.at(-1))) return null
  if (labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null
  if (/\.(?:localhost|local|internal|lan|home|arpa|onion|invalid|test)$/.test(url.hostname)) return null
  if (/(?:token|session|password|secret|api-?key|oauth|saml|sign-?in|log-?in|callback|patient|[0-9]{5})/i.test(raw)) return null
  return url.href
}

module.exports = { libraryUrl }
