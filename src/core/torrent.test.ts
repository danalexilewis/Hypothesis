import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { describe, expect, it } from 'vitest'
// @ts-expect-error library has no types
import WebTorrent from 'webtorrent'
// @ts-expect-error library has no types
import MemoryChunkStore from 'memory-chunk-store'
// @ts-expect-error library has no types
import Wire from 'bittorrent-protocol'
import { PublicTorrentService } from './torrent'
import { TorrentDownloads } from './torrent-download'
import { writeJson } from './paths'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => boolean, timeout = 10000) {
  const end = Date.now() + timeout
  while (!check()) { if (Date.now() > end) throw new Error('Timed out waiting for torrent'); await pause(20) }
}
async function rootForTest() {
  const root = await mkdtemp(path.join(tmpdir(), 'torrent-test-'))
  await mkdir(path.join(root, 'content/notes'), { recursive: true })
  return root
}

it('installs the reviewed protocol source used by the desktop build', async () => {
  const [reviewed, installed] = await Promise.all([
    readFile(path.resolve('vendor/bittorrent-protocol/index.js')),
    readFile(path.resolve('node_modules/bittorrent-protocol/index.js')),
  ])
  expect(installed).toEqual(reviewed)
})

it('bounds untrusted peer frames before waiting for their contents', async () => {
  const handshake = Buffer.concat([Buffer.from([19]), Buffer.from('BitTorrent protocol'), Buffer.alloc(48)])
  const wire = new Wire()
  try {
    wire.write(handshake)
    await until(() => wire._parserSize === 4)
    const accepted = Buffer.alloc(4 + 1024 * 1024)
    accepted.writeUInt32BE(1024 * 1024)
    accepted[4] = 255 // An unknown message is harmless and proves the boundary was parsed.
    let received = 0
    wire.on('unknownmessage', () => { received++ })
    wire.write(accepted)
    await until(() => received === 1)
    expect(wire.destroyed).toBe(false)
    const header = Buffer.alloc(4)
    header.writeUInt32BE(0xffffffff) // Also covers values whose signed representation is negative.
    wire.write(Buffer.concat([header, Buffer.alloc(256 * 1024)]))
    await until(() => wire.destroyed || wire.destroying)
    expect(wire._inputLimitExceeded).toBe(true)
    expect(wire._bufferSize).toBe(0)
  } finally { wire.destroy() }
  const second = new Wire()
  try {
    second.write(handshake)
    await until(() => second._parserSize === 4)
    const header = Buffer.alloc(4)
    header.writeUInt32BE(1024 * 1024 + 1)
    second.write(header.subarray(0, 2))
    second.write(header.subarray(2))
    await until(() => second.destroyed || second.destroying)
    expect(second._inputLimitExceeded).toBe(true)
    expect(second._bufferSize).toBe(0)
  } finally { second.destroy() }
})

describe('public sharing', () => {
  it('shares only the explicitly selected screened note over localhost and closes its socket', async () => {
    const root = await rootForTest()
    await writeFile(path.join(root, 'content/notes/allowed.md'), '---\ntitle: Shared test note\n---\n\nSynthetic selected text.\n')
    await writeFile(path.join(root, 'content/notes/unselected.md'), 'SECRET unrelated note that must not be sent.\n')
    let port = 0
    const service = new PublicTorrentService(root, { dht: false, onClient(client) { client.on('listening', () => { port = client.torrentPort }) } })
    const receiver = new WebTorrent({ dht: false, tracker: false, lsd: false, utp: false, natUpnp: false, natPmp: false })
    try {
      expect(service.list()).toEqual([])
      const started = await service.start('note', 'allowed', 'public')
      await until(() => !!port && !!service.list()[0]?.magnet && service.list()[0]?.status === 'active')
      const magnet = service.list()[0].magnet!
      const torrent = receiver.add(magnet, { store: MemoryChunkStore, announce: [] })
      await until(() => !!torrent.infoHash)
      torrent.addPeer(`127.0.0.1:${port}`)
      await until(() => torrent.done)
      const chunks: Buffer[] = []
      for await (const chunk of torrent.files[0]) chunks.push(Buffer.from(chunk))
      const received = Buffer.concat(chunks).toString()
      expect(received).toContain('Synthetic selected text.')
      expect(received).not.toContain('unrelated note')
      expect(torrent.files[0].name).toBe('note.md')
      const downloads = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
      const incoming = downloads.start(magnet).id
      await until(() => ['ready', 'error'].includes(downloads.status(incoming)?.status ?? ''))
      expect(await downloads.preview(incoming)).toMatchObject({ status: 'ready', kind: 'note', title: 'Shared test note' })
      const approval = await downloads.approve(incoming, async bytes => {
        expect(bytes).toEqual(Buffer.concat(chunks))
        return 'saved'
      })
      expect(approval).toEqual({ status: 'approved', result: 'saved' })
      await service.stop(started.id)
      expect(service.list()).toEqual([])
      const canConnect = await new Promise<boolean>(resolve => {
        const socket = net.connect(port, '127.0.0.1')
        socket.once('connect', () => { socket.destroy(); resolve(true) })
        socket.once('error', () => resolve(false))
      })
      expect(canConnect).toBe(false)
    } finally {
      await service.stopAll()
      await new Promise<void>(resolve => receiver.destroy(() => resolve()))
      await rm(root, { recursive: true, force: true })
    }
  }, 20000)
  it('does not create a network client for missing, clinical, credential-bearing or unapproved items', async () => {
    const root = await rootForTest()
    let clients = 0
    const service = new PublicTorrentService(root, { dht: false, onClient() { clients++ } })
    try {
      await writeFile(path.join(root, 'content/notes/clinical.md'), 'Patient MRN: ABC123')
      await writeFile(path.join(root, 'content/notes/secret.md'), 'api_key = secret-12345')
      await expect(service.start('note', 'clinical', 'public')).rejects.toThrow(/clinical data/)
      await expect(service.start('note', 'secret', 'public')).rejects.toThrow(/credentials/)
      await expect(service.start('note', '../secret', 'public')).rejects.toThrow(/Select/)
      await writeJson(path.join(root, 'library/manifest.json'), { version: 1, documents: {} })
      await expect(service.start('paper', 'unselected', 'public')).rejects.toThrow(/imported paper/)
      expect(clients).toBe(0)
      expect(service.list()).toEqual([])
    } finally { await rm(root, { recursive: true, force: true }) }
  })
})


it('rejects cross-origin and non-JSON requests before sharing', async () => {
  const { POST } = await import('../../app/api/torrents/route')
  const make = (origin: string, contentType: string) => new Request('http://localhost:3000/api/torrents', { method: 'POST', headers: { host: 'localhost:3000', origin, 'content-type': contentType }, body: '{"action":"start"}' })
  expect((await POST(make('http://attacker.example', 'application/json'))).status).toBe(403)
  expect((await POST(make('http://localhost:3000', 'text/plain'))).status).toBe(403)
})


it('can stop immediately while a public share is starting', async () => {
  const root = await rootForTest()
  const service = new PublicTorrentService(root, { dht: false })
  try {
    await writeFile(path.join(root, 'content/notes/start.md'), 'Synthetic note for immediate cancellation.')
    const share = await service.start('note', 'start', 'public')
    await service.stop(share.id)
    expect(service.list()).toEqual([])
  } finally { await service.stopAll(); await rm(root, { recursive: true, force: true }) }
})
