// Individual, researcher-selected downloads only. Never crawl a repository.
// The provider strips credentials and queries before matching and rejects redirects.
const deposits = new Map([
  ['eprints.whiterose.ac.uk', /^\/(?:id\/eprint\/)?\d+\/\d+\//],
  ['discovery.ucl.ac.uk', /^\/id\/eprint\/\d+\/\d+\//],
  ['kar.kent.ac.uk', /^\/\d+\/\d+\//],
  ['centaur.reading.ac.uk', /^\/\d+\/\d+\//],
])
const repositoryHosts = Object.freeze([...deposits.keys()])

function repositoryUrl(url) {
  if (url?.protocol !== 'https:' || url.username || url.password || url.port ||
      url.href !== url.origin + url.pathname) return
  const prefix = deposits.get(url.hostname)?.exec(url.pathname)
  if (!prefix) return
  try {
    const filename = decodeURIComponent(url.pathname.slice(prefix[0].length))
    if (!/^[\p{L}\p{M}\p{N}\p{Pd}_.()~+ ]+\.pdf$/iu.test(filename)) return
    // Older White Rose metadata omits the current deposit prefix.
    if (url.hostname === 'eprints.whiterose.ac.uk' && !url.pathname.startsWith('/id/eprint/')) {
      return url.origin + '/id/eprint' + url.pathname
    }
    return url.href
  } catch { /* Malformed escape in a provider filename. */ }
}

module.exports = { repositoryHosts, repositoryUrl }
