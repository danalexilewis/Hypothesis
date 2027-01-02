// Turns on device access in the real Electron app, then uses the library from a
// phone-sized browser. Tailscale itself is replaced by a stand-in command and proxy.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron, chromium, devices, type Page } from 'playwright'
import { ingestApprovedPdf } from '../../src/core/approved-import'
import { minimalPdf } from '../../src/core/pdf-fixture'

const home = await mkdtemp(path.join(tmpdir(), 'hypothesis-devices-'))
const root = path.join(home, 'Hypothesis Library')
const state = path.join(home, 'Profile', 'services')
const shots = process.env.HYPOTHESIS_SCREENSHOTS
Object.assign(process.env, {
  HYPOTHESIS_LAYOUT_DIR: path.resolve('tools'),
  HYPOTHESIS_LAYOUT_PYTHON: path.resolve('tools/.venv/bin/python'),
  QMD_CONFIG_DIR: path.join(state, 'config'),
  XDG_CACHE_HOME: path.join(state, 'cache'),
})
const host = 'mac.example.ts.net', login = 'reader@example.org'
const title = 'Timing of alpine flower visits'
await mkdir(root, { recursive: true })
assert.equal((await ingestApprovedPdf(root, minimalPdf([title, 'Alpine plots flowered early after warm springs.'], title))).decision, 'study')

const cli = path.join(home, 'tailscale')
await writeFile(cli, `#!/bin/sh\n[ "$1" = status ] && echo '${JSON.stringify({ BackendState: 'Running', Self: { DNSName: host + '.', UserID: 7 }, User: { 7: { LoginName: login } } })}'\nexit 0\n`)
await chmod(cli, 0o755)

// Like Serve: ends TLS, drops the mount point, joins the target path and names the caller.
const key = path.join(home, 'key.pem'), cert = path.join(home, 'cert.pem')
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=' + host, '-keyout', key, '-out', cert], { stdio: 'ignore' })
const serve = https.createServer({ key: await readFile(key), cert: await readFile(cert) }, (request, response) => {
  const target = '/hypothesis' + (request.url!.slice('/hypothesis'.length) || '/')
  const forward = http.request({ host: '127.0.0.1', port: 3312, path: target, method: request.method, headers: { ...request.headers, 'tailscale-user-login': login, 'x-forwarded-for': '100.64.0.2' } }, (answer) => {
    response.writeHead(answer.statusCode!, answer.headers)
    answer.pipe(response)
  })
  forward.on('error', () => response.writeHead(502).end())
  request.pipe(forward)
})
serve.on('upgrade', (request, socket) => {
  const forward = http.request({ host: '127.0.0.1', port: 3312, path: request.url, headers: { ...request.headers, 'tailscale-user-login': login } })
  forward.on('upgrade', (answer, upstream, head) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(answer.headers).map(([name, value]) => `${name}: ${value}\r\n`).join('') + '\r\n')
    socket.write(head)
    upstream.pipe(socket).pipe(upstream)
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })
  forward.on('response', () => socket.destroy()).on('error', () => socket.destroy()).end()
}).listen(0, '127.0.0.1')
await once(serve, 'listening')

const env = { ...process.env, HYPOTHESIS_TAILSCALE_CLI: cli, HYPOTHESIS_TEST_HOME: home, HYPOTHESIS_DESKTOP_DEV: '1', HYPOTHESIS_DEV_NODE: process.execPath } as Record<string, string>
delete env.ELECTRON_RUN_AS_NODE
const browser = await chromium.launch({ channel: 'chromium', args: [`--host-resolver-rules=MAP ${host}:443 127.0.0.1:${(serve.address() as { port: number }).port}`] })
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [path.resolve('tools/desktop/main.cjs')], env })
try {
  const desk = await app.firstWindow()
  desk.setDefaultTimeout(60_000)
  const shot = async (page: Page, name: string) => { if (shots) { await page.waitForTimeout(800); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
  await desk.getByRole('button', { name: 'Dismiss guide' }).click()
  await desk.getByRole('link', { name: 'Sharing', exact: true }).first().click()
  const toggle = desk.getByRole('switch')
  await toggle.click()
  await desk.getByText(`https://${host}/hypothesis`).waitFor()
  await app.evaluate(({ clipboard }) => { clipboard.writeText = ((text: string) => { (globalThis as { copied?: string }).copied = text }) as never })
  await desk.getByRole('button', { name: 'Copy link' }).click()
  await desk.getByRole('button', { name: 'Copied' }).waitFor()
  const address = await app.evaluate(() => (globalThis as { copied?: string }).copied)
  assert.equal(address, `https://${host}/hypothesis`)
  await shot(desk, 'devices-on')

  const phone = await (await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, ignoreHTTPSErrors: true } as object)).newPage()
  phone.setDefaultTimeout(60_000)
  phone.on('pageerror', (error) => console.log('PAGEERROR', error.message))
  await phone.goto(address!)
  await phone.locator('html[data-remote]').waitFor()
  const dismiss = phone.getByRole('button', { name: 'Dismiss guide' })
  await dismiss.waitFor({ timeout: 10_000 }).then(() => dismiss.click()).catch(() => undefined)
  await shot(phone, 'phone-home')
  for (const href of ['import', 'settings', 'sharing', 'searches']) {
    assert.equal(await phone.locator(`a[href="/hypothesis/${href}"]:visible`).count(), 0, href)
    await phone.goto(`${address}/${href}`)
    assert.equal(new URL(phone.url()).pathname, '/hypothesis')
  }

  // Highlight by touch
  await phone.goto(address!)
  await phone.getByRole('link', { name: title }).first().click()
  const words = phone.getByText('Alpine plots flowered early').last()
  await words.waitFor()
  await phone.waitForTimeout(1500)
  await words.evaluate((element) => {
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    let node = walk.nextNode()
    while (node && !node.textContent!.includes('Alpine plots')) node = walk.nextNode()
    const at = node!.textContent!.indexOf('Alpine plots')
    getSelection()!.setBaseAndExtent(node!, at, node!, at + 12)
    document.dispatchEvent(new Event('selectionchange'))
    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  const highlight = phone.getByRole('button', { name: 'Highlight', exact: true })
  await highlight.waitFor()
  await highlight.scrollIntoViewIfNeeded()
  await shot(phone, 'phone-highlight')
  await highlight.tap()
  await phone.getByText('Highlight saved.').waitFor()

  // Save a link, which only waits for review
  const content = async () => (await readdir(path.join(root, 'content/references'), { recursive: true })).sort()
  const before = await content()
  await phone.goto(`${address}?view=findings`)
  if (!await phone.getByLabel('Save a link to review later').isVisible().catch(() => false)) {
    await phone.goto(address!)
    await phone.getByRole('link', { name: /Findings/ }).first().click()
  }
  await phone.getByLabel('Save a link to review later').fill('https://example.org/reports/alpine')
  await phone.getByRole('button', { name: 'Save link' }).tap()
  await phone.getByText('Saved for review: example.org/reports/alpine').waitFor()
  await shot(phone, 'phone-link')
  assert.deepEqual(await content(), before)
  await phone.getByRole('button', { name: /example.org\/reports\/alpine/ }).tap()
  assert.equal(await phone.getByRole('button', { name: /^(Reject|Add paper|Later)/ }).filter({ visible: true }).count(), 0)
  await shot(phone, 'phone-finding')

  // Notes and to-dos
  await phone.goto(`${address}/notes`)
  await phone.getByRole('link', { name: 'New note', exact: true }).first().tap()
  await phone.getByLabel('Note title').fill('From the train')
  await phone.locator('[contenteditable="true"]').first().click()
  await phone.keyboard.type('Ask about spring warmth.')
  await shot(phone, 'phone-note')
  await phone.getByRole('button', { name: /^Save/ }).filter({ visible: true }).first().tap()
  await phone.getByRole('heading', { name: 'From the train' }).first().waitFor()
  await phone.goto(`${address}/todos`)
  await phone.locator('html[data-remote]').waitFor() // The page is ready for typing.
  await phone.getByLabel('To-do', { exact: true }).fill('Read the alpine paper')
  await phone.getByRole('button', { name: 'Add to-do' }).first().tap()
  await phone.getByRole('checkbox', { name: 'Complete to-do' }).click()
  await phone.getByRole('checkbox', { name: 'Reopen to-do' }).waitFor()
  await shot(phone, 'phone-todos')
  const post = (route: string, data: object) => phone.evaluate(async ([url, body]) => {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    return { status: response.status, text: await response.text() }
  }, ['/hypothesis/api/' + route, JSON.stringify(data)])
  for (const route of ['discoveries', 'ingest', 'repair', 'torrents', 'peers', 'pdf-preview']) assert.equal((await post(route, {})).status, 403, route)
  console.log('PASS device access, touch highlight, saved link and refused changes')

  await toggle.click()
  await desk.getByRole('switch', { name: 'Turn on' }).waitFor()
  await assert.rejects(phone.goto(address!), /ERR_HTTP_RESPONSE_CODE_FAILURE/)
  console.log('PASS turning access off')
} catch (error) {
  if (shots) for (const [index, page] of [...browser.contexts().flatMap((context) => context.pages()), ...app.windows()].entries()) await page.screenshot({ path: path.join(shots, `failed-${index}.png`) }).catch(() => undefined)
  throw error
} finally {
  await browser.close().catch(() => undefined)
  await app.close().catch(() => undefined)
  serve.closeAllConnections()
  serve.close()
  await rm(home, { recursive: true, force: true })
}
