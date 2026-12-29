import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { hypothesisClient } from './client'
import { hypothesisRoot } from './core/paths'
import { enableWatchTimer, installWatch, readRegistry, runWatch, watchStatus } from './core/watch'
import { startMcp } from './mcp'
import { startProxy } from './prefix-proxy'
import { doctor, formatDoctor } from './core/doctor'
import { setup } from './core/setup'

const exec = promisify(execFile)

const help = `hypothesis ingest <file-or-folder>
hypothesis index
hypothesis search <query>
hypothesis repair
hypothesis status
hypothesis doctor
hypothesis setup
hypothesis watch [run|status|install]
hypothesis serve [--dev] [--publish]

serve listens on 127.0.0.1 only. Use --publish to set up Tailscale Serve and Works.
`

async function main() {
  const [command, ...args] = process.argv.slice(2)
  const root = hypothesisRoot()
  const client = hypothesisClient(root)
  if (command === 'doctor') {
    const checks = await doctor(root)
    console.log(args.includes('--json') ? JSON.stringify(checks, null, 2) : formatDoctor(checks))
    if (checks.some(check => check.state === 'missing' || check.state === 'broken')) process.exitCode = 1
    return
  }
  if (command === 'setup') {
    await setup(root)
    return
  }
  if (command === 'ingest') {
    const target = args[0]
    if (!target) throw new Error('Give hypothesis ingest a PDF or a folder.')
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
    if (!query) throw new Error('Give hypothesis search a query.')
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
  if (command === 'watch') {
    await watch(root, args[0])
    return
  }
  if (command === 'serve') {
    await serve(root, args.includes('--dev'), args.includes('--publish') && !args.includes('--no-publish'))
    return
  }
  console.log(help)
  if (command && command !== 'help' && command !== '--help') process.exitCode = 1
}

async function watch(root: string, sub: string | undefined) {
  if (sub === 'status') {
    console.log(await watchStatus(root))
    return
  }
  if (sub === 'install') {
    const registry = await readRegistry(root)
    await installWatch(root)
    await enableWatchTimer()
    console.log(`Timer: ${registry.schedule.weekday} ${registry.schedule.time} ${registry.schedule.timezone}`)
    console.log('Unit: hypothesis-watch.timer')
    return
  }
  if (sub && sub !== 'run') throw new Error('Use hypothesis watch, hypothesis watch status, or hypothesis watch install.')
  const result = await runWatch({ root })
  console.log(result.dir)
  for (const search of result.searches) {
    console.log(`${search.ok ? search.staged : 'failed'}\t${search.id}${search.error ? `\t${search.error}` : ''}`)
  }
}

async function serve(root: string, dev: boolean, shouldPublish: boolean) {
  const warnings = (await doctor(root)).filter(check => check.state === 'missing' || check.state === 'broken')
  if (warnings.length) console.warn(`Hypothesis readiness warnings:\n${formatDoctor(warnings)}`)
  const nextPort = Number(process.env.HYPOTHESIS_NEXT_PORT ?? 3311)
  const proxyPort = Number(process.env.HYPOTHESIS_PROXY_PORT ?? 3310)
  const mcpPort = Number(process.env.HYPOTHESIS_MCP_PORT ?? 8787)
  const prefix = process.env.HYPOTHESIS_BASE_PATH ?? '/hypothesis'
  if (!dev && !existsSync(path.join(root, '.next'))) {
    throw new Error('Run npm run build before hypothesis serve. Pass --dev to use the development server.')
  }
  const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next')
  const child = spawn(process.execPath, [nextBin, dev ? 'dev' : 'start', '-H', '127.0.0.1', '-p', String(nextPort)], {
    cwd: root,
    env: {
      ...process.env,
      HYPOTHESIS_ROOT: root,
      HYPOTHESIS_BASE_PATH: prefix,
    },
    stdio: 'inherit',
  })
  const stop = () => {
    child.kill('SIGTERM')
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  let mcpReady = false
  try {
    try {
      await startMcp(root, mcpPort)
      mcpReady = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      console.warn(`MCP is unavailable: port ${mcpPort} is already in use. The library remains available.`)
    }
    await startProxy({ listen: proxyPort, nextPort, mcpPort: mcpReady ? mcpPort : undefined, prefix })
  } catch (error) {
    child.kill('SIGTERM')
    throw error
  }
  const local = `http://127.0.0.1:${proxyPort}${prefix}`
  try {
    await waitFor(`${local}/api/status`)
  } catch (error) {
    child.kill('SIGTERM')
    throw error
  }
  console.log(`Hypothesis is on ${local}`)
  if (shouldPublish) await publish(prefix, proxyPort)
  child.on('exit', (code) => process.exit(code ?? 0))
  await new Promise(() => {})
}

async function publish(prefix: string, proxyPort: number) {
  try {
    const host = await tailnetHost()
    const publicUrl = `https://${host}${prefix}`
    await exec('tailscale', ['serve', '--bg', '--set-path', prefix, '--yes', `http://127.0.0.1:${proxyPort}`])
    await exec('works', ['publish', 'served', 'Hypothesis', publicUrl])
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
  throw new Error(`Hypothesis did not answer ${url}`)
}

async function tailnetHost(): Promise<string> {
  const { stdout } = await exec('tailscale', ['status', '--json'])
  const parsed = JSON.parse(stdout) as { Self?: { DNSName?: string } }
  const name = parsed.Self?.DNSName?.replace(/\.$/, '')
  if (!name) throw new Error('No MagicDNS host was found. Skipping publication.')
  return name
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
