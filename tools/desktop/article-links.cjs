const { mkdirSync, writeFileSync } = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')

function registerProtocol(app) {
  if (process.platform === 'linux') {
    // The portable Linux archive has no installer to register a desktop file.
    const dir = path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local/share'), 'applications')
    const name = 'org.hypothesis.library.desktop'
    const exe = process.execPath
    if (/[\r\n]/.test(exe)) return
    const quoted = exe
      .replaceAll('%', '%%')
      .replace(/["`$\\]/g, '\\$&')
      .replaceAll('\\', '\\\\')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, name),
      [
        '[Desktop Entry]',
        'Type=Application',
        'Name=Hypothesis',
        'NoDisplay=true',
        'Exec="' + quoted + '" %u',
        'MimeType=x-scheme-handler/hypothesis;',
        '',
      ].join('\n'),
    )
    execFile('xdg-mime', ['default', name, 'x-scheme-handler/hypothesis'], () => {})
  } else if (!app.isDefaultProtocolClient('hypothesis')) {
    app.setAsDefaultProtocolClient('hypothesis')
  }
}

// Accept only the article scheme from the OS. The private local server checks
// identifiers and chooses a relative destination. Never navigate to the input.
function articleEvents(app, args) {
  const queue = new Set()
  let resolve
  let active = false
  async function drain() {
    if (!resolve || active) return
    active = true
    try {
      for (const link of queue) {
        try {
          await resolve(link)
        } finally {
          queue.delete(link)
        }
      }
    } finally {
      active = false
    }
  }
  function enqueue(values) {
    const link = values.find((value) => typeof value === 'string' && /^hypothesis:\/\/article\//i.test(value))
    if (link && link.length <= 768 && queue.size < 8) {
      queue.add(link)
      void drain()
    }
  }
  app.on('open-url', (event, url) => {
    event.preventDefault()
    enqueue([url])
  })
  app.on('second-instance', (_event, argv) => enqueue(argv))
  enqueue(args)
  return (handler) => {
    resolve = handler
    void drain()
  }
}

async function destination(origin, secret, url, request = fetch) {
  const result = await request(origin + '/hypothesis/api/links', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'x-hypothesis-session': secret },
    body: JSON.stringify({ url }),
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  })
  if (!result.ok) throw Error()
  const { href } = await result.json()
  if (typeof href !== 'string' || !/^\/(?:references\/|\?view=findings&)/.test(href)) throw Error()
  const target = new URL('/hypothesis' + href, origin)
  if (target.origin !== origin || !/^\/hypothesis\/(references\/|$)/.test(target.pathname)) throw Error()
  return target.href
}
module.exports = { articleEvents, destination, registerProtocol }
