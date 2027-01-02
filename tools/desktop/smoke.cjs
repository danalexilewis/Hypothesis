// Run with the packaged executable in ELECTRON_RUN_AS_NODE mode and a public fixture.
const { fork } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { tmpdir } = require('node:os')

const directory = fs.mkdtempSync(path.join(tmpdir(), 'Hypothesis test '))
const root = path.join(directory, 'Library')
const state = path.join(directory, 'State')
const runtime = path.resolve(path.dirname(process.execPath),
  process.platform === 'darwin' ? '../Resources/hypothesis' : 'resources/hypothesis')
const fixture = path.resolve(process.argv[2] || 'examples/pdfs/frontiers-asymmetric-graves-2020.pdf')

async function test() {
  const child = fork(path.join(runtime, 'backend.cjs'), [], {
    cwd: runtime, env: { ...process.env, HYPOTHESIS_ROOT: root, HYPOTHESIS_STATE_DIR: state },
  })
  const timer = setTimeout(() => child.kill(), 180000)
  try {
    const ready = await Promise.race([once(child, 'message').then(([message]) => message),
      once(child, 'exit').then(() => { throw Error('Backend stopped before ready') })])
    if (ready.error) throw Error(ready.error)
    assert(ready.mcp, 'Port 8787 must be free')
    const base = ready.origin + '/hypothesis'
    const headers = { 'X-Hypothesis-Session': ready.secret, 'Content-Type': 'application/json' }
    assert.equal((await fetch(base)).status, 403)
    assert.match(await (await fetch(base + '/import', { headers })).text(), /Choose a PDF/)
    const candidate = path.join(root, 'Papers', 'test.pdf')
    fs.copyFileSync(fixture, candidate)
    const previewRequest = async (body) => {
      const response = await fetch(base + '/api/pdf-preview', { headers, method: 'POST', body: JSON.stringify(body) })
      assert.equal(response.status, 200)
      return response.json()
    }
    const first = await previewRequest({ action: 'preview', path: candidate })
    assert.equal(first.status, 'ready')
    fs.appendFileSync(candidate, '\nchanged')
    assert.equal((await previewRequest({ action: 'approve', token: first.token })).status, 'changed')
    fs.copyFileSync(fixture, candidate)
    const ingest = async () => {
      const preview = await previewRequest({ action: 'preview', path: candidate })
      assert.equal(preview.status, 'ready')
      const approval = await previewRequest({ action: 'approve', token: preview.token })
      assert.equal(approval.status, 'approved')
      return approval.result
    }
    const receipt = await ingest()
    assert.equal(receipt.decision, 'study', receipt.detail)
    assert.equal((await ingest()).decision, 'unchanged')
    const doc = JSON.parse(fs.readFileSync(path.join(root, 'library/manifest.json'))).documents[receipt.id]
    assert(doc.markdownPath.startsWith(path.join(root, 'content')))
    assert(fs.existsSync(doc.markdownPath))
    assert(fs.existsSync(path.join(state, 'cache/qmd/hypothesis.sqlite')), 'qmd index missing')
    const token = fs.readFileSync(path.join(state, 'mcp-token'), 'utf8').trim()
    const url = 'http://127.0.0.1:8787/mcp'
    assert.equal((await fetch(url, { method: 'POST' })).status, 401)
    async function rpc(method, params) {
      const response = await fetch(url, { method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
      assert.equal(response.status, 200)
      return (await response.json()).result
    }
    assert((await rpc('initialize')).capabilities.tools)
    const names = (await rpc('tools/list')).tools.map(tool => tool.name)
    assert.deepEqual(names, ['status', 'search', 'reference', 'referenceSearch', 'referenceLinks', 'graph', 'projects', 'project', 'suggestAbstracts', 'lookAtScreen', 'usePointer', 'putPointerAway'])
    assert((await rpc('tools/call', { name: 'ingest' })).isError)
    const result = await rpc('tools/call', { name: 'search', arguments: { q: 'thyroid' } })
    assert(!result.isError, 'MCP search failed')
    const hits = JSON.parse(result.content[0].text).hits
    assert(hits.some(hit => hit.href === '/references/' + receipt.id))
    // Delete only the disposable test index. The next UI search must rebuild it from disk.
    fs.unlinkSync(path.join(state, 'cache/qmd/hypothesis.sqlite'))
    const web = await fetch(base + '/api/search?q=thyroid', { headers })
    const rebuilt = await web.json()
    assert(rebuilt.index.rebuilt && rebuilt.index.ok)
    assert.deepEqual(rebuilt.hits, hits)
    const pdf = await fetch(base + '/pdfs/' + receipt.id, { headers })
    assert.equal(pdf.headers.get('content-type'), 'application/pdf')
    assert(Buffer.from(await pdf.arrayBuffer()).equals(fs.readFileSync(fixture)))
    const peerHeaders = { ...headers, Origin: ready.origin }
    const identity = await fetch(base + '/api/peers', { headers: peerHeaders, method: 'POST', body: '{"action":"identity"}' })
    assert.equal(identity.status, 200)
    const identityResult = await identity.json()
    assert.match(identityResult.certificate, /BEGIN CERTIFICATE/)
    assert(!JSON.stringify(identityResult).includes('PRIVATE KEY'))
    assert.equal((await fetch(base + '/api/peers', { headers: peerHeaders, method: 'POST', body: '{"action":"stop"}' })).status, 200)
    const torrents = await fetch(base + '/api/torrents', { headers })
    assert.equal(torrents.status, 200)
    assert.deepEqual((await torrents.json()).shares, [])
    console.log('PASS', process.platform, process.arch, receipt.pages, 'pages, verified preview/import, qmd, authenticated read-only MCP, public share readiness and private peer identity')
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && !child.signalCode) {
      child.kill()
      await once(child, 'exit')
    }
  }
}

test().catch(error => {
  console.error(error.message)
  process.exitCode = 1
}).finally(() => fs.rmSync(directory, { recursive: true, force: true }))
