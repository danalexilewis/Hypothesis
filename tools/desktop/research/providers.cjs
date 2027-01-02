// Main process only. Never serialize a copy directly to the renderer.
const { isIP } = require('node:net')
const { repositoryUrl } = require('./repositories.cjs')
const names = { unpaywall: 'Unpaywall', openalex: 'OpenAlex' }
const order = ['published', 'accepted', 'submitted', 'unknown']
const testDoi = '10.7717/peerj.4375'
const cooldowns = new Map()

// Only messages constructed here may cross IPC. Network and JSON errors can
// contain the request URL, contact address, credentials or response excerpts.
class ProviderError extends Error {}

function rateLimit(host, retry) {
  if (retry) {
    const until = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry)
    if (Number.isFinite(until) && until > Date.now()) cooldowns.set(host, until)
  }
  const seconds = Math.ceil((cooldowns.get(host) - Date.now()) / 1000)
  if (seconds > 0) throw new ProviderError(`Rate limit reached. Retry in ${seconds} seconds.`)
}

async function request(url, key, pdf, signal) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), pdf ? 20000 : 10000)
  const stop = () => controller.abort()
  signal?.addEventListener('abort', stop, { once: true })
  const limit = (pdf ? 20 : 1) * 1024 * 1024
  try {
    if (signal?.aborted) throw new ProviderError('Request cancelled.')
    rateLimit(url.hostname)
    const headers = { accept: pdf ? 'application/pdf' : 'application/json' }
    if (key) headers.authorization = 'Bearer ' + key
    const response = await fetch(url.href, {
      redirect: 'error', credentials: 'omit', signal: controller.signal, headers,
    })
    if (response.status === 429 || response.status === 503) {
      rateLimit(url.hostname, response.headers.get('retry-after'))
      throw new ProviderError('Service busy or quota reached. Try again later.')
    }
    if ([401, 403, 422].includes(response.status) && (!pdf || key)) {
      throw new ProviderError('Connection rejected. Check Research sources in Settings.')
    }
    if (response.status === 404) throw new ProviderError('No matching record or file.')
    if (response.status !== 200 || !response.body) throw new ProviderError('Source unavailable.')
    const length = response.headers.get('content-length')
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) throw new ProviderError('File too large.')
    const chunks = []
    let total = 0
    for await (const chunk of response.body) {
      total += chunk.byteLength
      if (total > limit) throw new ProviderError('File too large.')
      chunks.push(chunk)
    }
    const bytes = Buffer.concat(chunks, total)
    if (!pdf) return JSON.parse(bytes.toString('utf8'))
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new ProviderError('Source did not return a PDF.')
    return bytes
  } catch (error) {
    if (error instanceof ProviderError) throw error
    if (signal?.aborted) throw new ProviderError('Request cancelled.')
    throw new ProviderError(controller.signal.aborted ? 'Request timed out.' : 'Source unavailable.')
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', stop)
    controller.abort()
  }
}

function canonical(value, credentials) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value)) return
  try {
    const url = new URL(value)
    const host = url.hostname
    if (url.username || url.password || url.port || isIP(host) ||
        !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/.test(host) ||
        /\.(?:local|localhost|internal|lan|home|arpa|onion)$/.test(host)) return
    url.search = ''
    url.hash = ''
    const decoded = decodeURIComponent(url.href).toLowerCase()
    if (/[%@?#\\\x00-\x1f]|(?:token|key|signature|session)=/i.test(decoded)) return
    if (Object.values(credentials).some(secret => secret && decoded.includes(secret.toLowerCase()))) return
    return url
  } catch { return }
}

// Public university deposit files only. Do not fetch arbitrary provider URLs,
// follow redirects, or replay query strings, cookies or provider credentials.
function repository(value, credentials) {
  const url = canonical(value, credentials)
  return url && repositoryUrl(url)
}

function location(provider, row, credentials, fallback) {
  const alex = provider === 'openalex'
  if (!row || (alex && row.is_oa !== true)) return
  const file = alex ? row.pdf_url : row.url_for_pdf
  const pdf = repository(file, credentials)
  const page = canonical(alex ? row.landing_page_url : row.url_for_landing_page, credentials)
  // An unsupported file is never exposed as a link. Offer the article record
  // when the provider only has a file and no independent landing page.
  const landing = page && !/\.pdf$/i.test(page.pathname) ? page.href
    : !pdf && canonical(file, credentials) ? fallback : undefined
  if (!pdf && !landing) return
  const host = new URL(pdf || landing).hostname
  const version = row.version === 'publishedVersion' ? 'published'
    : row.version === 'acceptedVersion' ? 'accepted'
    : row.version === 'submittedVersion' ? 'submitted' : 'unknown'
  const license = typeof row.license === 'string' &&
    /^(?:cc0|cc-by(?:-nc)?(?:-sa|-nd)?|public-domain|publisher-specific-oa|other-oa)(?:-\d\.\d)?$/i.test(row.license)
    ? row.license.toLowerCase() : undefined
  return { provider, host, landing, version, license, downloadable: !!pdf, pdf }
}

function validKey(key) {
  return typeof key === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(key)
}

async function find(provider, { doi, pmid }, credentials, signal) {
  const alex = provider === 'openalex'
  const credential = credentials[provider]
  if (alex ? !validKey(credential) : typeof credential !== 'string' || credential.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(credential)) throw new ProviderError('Check your connection details in Settings.')
  if (!doi && !alex) throw new ProviderError('A DOI is required.')
  const url = alex
    ? new URL('https://api.openalex.org/works/' + (doi ? 'doi:' + doi : 'pmid:' + pmid))
    : new URL('https://api.unpaywall.org/v2/' + doi)
  if (alex) url.searchParams.set('select', 'id,doi,ids,locations,has_content')
  else url.searchParams.set('email', credential)
  const data = await request(url, alex ? credential : undefined, false, signal)
  const dois = [data?.doi, data?.ids?.doi].filter(id => id != null)
  const pubmed = String(data?.ids?.pmid ?? '').replace(/^https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, '').replace(/\/$/, '')
  if ((doi && (!dois.length || dois.some(id => typeof id !== 'string' ||
      id.toLowerCase().replace(/^https?:\/\/doi\.org\//, '') !== doi.toLowerCase()))) ||
      (pmid && (alex || pubmed) && pubmed !== pmid)) {
    throw new ProviderError('The returned identifiers do not match this reference.')
  }
  const rows = alex ? data.locations : data.oa_locations
  if (!Array.isArray(rows)) throw new ProviderError('Incomplete metadata.')
  const fallback = canonical(doi ? 'https://doi.org/' + doi : 'https://pubmed.ncbi.nlm.nih.gov/' + pmid + '/', credentials)?.href
  const copies = rows.map(row => location(provider, row, credentials, fallback)).filter(Boolean)
  // The cache belongs to the work. It does not establish which location's
  // licence or version applies. Construct the endpoint from the validated ID.
  const work = alex && typeof data.id === 'string' && /^https:\/\/openalex\.org\/(W\d{1,16})$/.exec(data.id)?.[1]
  if (work && data.has_content?.pdf === true) {
    copies.push({ provider, work, host: 'content.openalex.org', version: 'unknown', metered: true, downloadable: true })
  }
  return copies
}

async function test(provider, value, signal) {
  if (!Object.hasOwn(names, provider)) throw new ProviderError('Unknown provider.')
  await find(provider, { doi: testDoi }, { [provider]: value }, signal)
}

async function lookup({ doi, pmid }, credentials, signal) {
  if ((!doi && !pmid) || (doi != null && (typeof doi !== 'string' ||
      !/^10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]{1,180}$/.test(doi) || doi.split('/').some(part => /^\.{1,2}$/.test(part)))) ||
      (pmid != null && (typeof pmid !== 'string' || !/^[1-9]\d{0,9}$/.test(pmid)))) {
    return { copies: [], errors: ['Invalid article identifier.'] }
  }
  const selected = Object.keys(names).filter(provider => credentials[provider])
  const results = await Promise.allSettled(selected.map(provider => find(provider, { doi, pmid }, credentials, signal)))
  const errors = []
  const unique = new Map()
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const reason = result.reason instanceof ProviderError ? result.reason.message : 'Source unavailable.'
      errors.push(names[selected[index]] + ' – ' + reason)
      return
    }
    for (const copy of result.value) {
      // Prefer the first source (Unpaywall) for the same file. Keep distinct
      // versions at the same journal URL when only landing pages are known.
      const key = copy.pdf || copy.work || copy.landing + '#' + copy.version
      const prior = unique.get(key)
      if (!prior || (prior.version === 'unknown' && copy.version !== 'unknown')) unique.set(key, copy)
    }
  })
  // A second index may know the deposit page but lack the direct file.
  // Keep the page on its preview card, without hiding other editions.
  for (const copy of unique.values()) {
    if (copy.pdf && copy.landing) unique.delete(copy.landing + '#' + copy.version)
  }
  const copies = [...unique.values()].sort((a, b) => order.indexOf(a.version) - order.indexOf(b.version)
    || Number(b.downloadable) - Number(a.downloadable))
  return { copies, errors }
}

async function download(copy, credentials, signal) {
  if (copy?.downloadable && copy.metered && copy.provider === 'openalex' &&
      typeof copy.work === 'string' && /^W\d{1,16}$/.test(copy.work) && validKey(credentials.openalex)) {
    return request(new URL('https://content.openalex.org/works/' + copy.work + '.pdf'), credentials.openalex, true, signal)
  }
  const pdf = copy?.downloadable && !copy.metered && repository(copy.pdf, credentials)
  if (!pdf) throw new ProviderError('Unsupported download.')
  return request(new URL(pdf), undefined, true, signal)
}

module.exports = { test, lookup, download }
