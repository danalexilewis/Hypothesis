import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { lewisClient } from './client'
import { lewisRoot } from './core/paths'
import { startMcp } from './mcp'
import { startProxy } from './prefix-proxy'

const exec = promisify(execFile)

const help = `lewis ingest <file-or-folder>
lewis index
lewis search <query>
lewis repair
lewis status
lewis serve [--dev] [--no-publish]

serve listens on 127.0.0.1 only. The public bookmark is the Tailscale path /lewis.
`

async function main() {
  const [command, ...args] = process.argv.slice(2)
  const root = lewisRoot()
  const client = lewisClient(root)
  if (command === 'ingest') {
    const target = args[0]
    if (!target) throw new Error('Give lewis ingest a PDF or a folder.')
    const result = await client.ingest({ body: { path: path.resolve(target) } })
    if (result.isErr()) throw new Error(result.error.message)
    for (const receipt of result.value.receipts) {
      console.log(`${receipt.decision}\t${receipt.pdfPath}\t${receipt.detail}`)
    }
    return
  }
  if (command === 'index') {
    const result = await client.reindex({})
    if (result.isErr()) throw new Error(result.error.message)
    console.log(result.value.ok ? `Indexed ${result.value.documents} at ${result.value.lastIndexedAt}` : result.value.detail)
    return
  }
  if (command === 'search') {
    const query = args.join(' ').trim()
    if (!query) throw new Error('Give lewis search a query.')
    const result = await client.search({ query: { q: query, limit: '10' } })
    if (result.isErr()) throw new Error(result.error.message)
    console.log(`Last indexed: ${result.value.index.lastIndexedAt ?? 'never'}`)
    for (const hit of result.value.hits) {
      console.log(`${hit.score.toFixed(2)}\t${hit.collection}\t${hit.title}\t${hit.href}`)
    }
    return
  }
  if (command === 'repair') {
    const result = await client.repair({})
    if (result.isErr()) throw new Error(result.error.message)
    for (const receipt of result.value.receipts) console.log(`${receipt.decision}\t${receipt.detail}`)
    if (result.value.receipts.length === 0) console.log('No scans are waiting.')
    return
  }
  if (command === 'status') {
    const result = await client.status({})
    if (result.isErr()) throw new Error(result.error.message)
    console.log(JSON.stringify(result.value, null, 2))
    return
  }
  if (command === 'serve') {
    await serve(root, args.includes('--dev'), args.includes('--no-publish'))
    return
  }
  console.log(help)
  if (command && command !== 'help' && command !== '--help') process.exitCode = 1
}

async function serve(root: string, dev: boolean, noPublish: boolean) {
  const nextPort = Number(process.env.LEWIS_NEXT_PORT ?? 3311)
  const proxyPort = Number(process.env.LEWIS_PROXY_PORT ?? 3310)
  const mcpPort = Number(process.env.LEWIS_MCP_PORT ?? 8787)
  const prefix = process.env.LEWIS_BASE_PATH ?? '/lewis'
  if (!dev && !existsSync(path.join(root, '.next'))) {
    throw new Error('Run npm run build before lewis serve. Pass --dev to use the development server.')
  }
  const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next')
  const child = spawn(process.execPath, [nextBin, dev ? 'dev' : 'start', '-H', '127.0.0.1', '-p', String(nextPort)], {
    cwd: root,
    env: {
      ...process.env,
      LEWIS_ROOT: root,
      LEWIS_BASE_PATH: prefix,
    },
    stdio: 'inherit',
  })
  const stop = () => {
    child.kill('SIGTERM')
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  await startMcp(root, mcpPort)
  await startProxy({ listen: proxyPort, nextPort, mcpPort, prefix })
  const local = `http://127.0.0.1:${proxyPort}${prefix}`
  try {
    await waitFor(`${local}/api/status`)
  } catch (error) {
    child.kill('SIGTERM')
    throw error
  }
  console.log(`Lewis is on ${local}`)
  if (!noPublish) await publish(prefix, proxyPort)
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {})
}

async function publish(prefix: string, proxyPort: number) {
  const host = await tailnetHost()
  const publicUrl = `https://${host}${prefix}`
  try {
    await exec('tailscale', ['serve', '--bg', '--set-path', prefix, '--yes', `http://127.0.0.1:${proxyPort}`])
    const works = existsSync('/home/dan/.local/bin/works') ? '/home/dan/.local/bin/works' : 'works'
    await exec(works, ['publish', 'served', 'Lewis', publicUrl])
    console.log(`Bookmark ${publicUrl}`)
    console.log('MCP is POST that host plus /mcp. The bearer key is library/mcp-token.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    console.error('The local server is up. Tailscale or Works was not updated.')
  }
}

async function waitFor(url: string) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Next is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Lewis did not answer ${url}`)
}

async function tailnetHost(): Promise<string> {
  try {
    const { stdout } = await exec('tailscale', ['status', '--json'])
    const parsed = JSON.parse(stdout) as { Self?: { DNSName?: string } }
    const name = parsed.Self?.DNSName?.replace(/\.$/, '')
    if (name) return name
  } catch {
    // Fall through to the known MagicDNS name.
  }
  return 'dan-lenovo-thinkpadx220.taild93340.ts.net'
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
