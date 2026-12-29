import { describe, expect, it, vi } from 'vitest'
import net from 'node:net'
import { createHash, randomBytes } from 'node:crypto'
// @ts-expect-error no upstream types
import WebTorrent from 'webtorrent'
// @ts-expect-error no upstream types
import MemoryChunkStore from 'memory-chunk-store'
// @ts-expect-error no upstream types
import bencode from 'bencode'
// @ts-expect-error no upstream types
import Wire from 'bittorrent-protocol'
// @ts-expect-error no upstream types
import DHT from 'bittorrent-dht'
import { TorrentDownloads, publicPeer } from './torrent-download'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as shared from './shared-markdown'

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(check: () => boolean, timeout = 10000) {
  const end = Date.now() + timeout
  while (!check()) { if (Date.now() > end) throw new Error('Timed out'); await delay(20) }
}
async function seed(bytes: Buffer, name = 'note.md') {
  const client = new WebTorrent({ dht: false, tracker: false, lsd: false, utp: false, natUpnp: false, natPmp: false })
  const torrent = client.seed(bytes, { name, store: MemoryChunkStore, announce: [] })
  await until(() => torrent.ready && client.torrentPort)
  return { client, torrent, port: client.torrentPort as number }
}
const close = (client: any) => new Promise<void>(resolve => client.destroy(() => resolve()))
async function study(body = 'A synthetic research report presents sufficient readable evidence and results for this study.') {
  const root = await mkdtemp(path.join(tmpdir(), 'torrent-markdown-'))
  try {
    await mkdir(path.join(root, 'content/notes'), { recursive: true })
    await writeFile(path.join(root, 'content/notes/study.md'), `---\ntitle: Synthetic research\n---\n\n${body}\n`)
    return (await shared.prepareSharedMarkdown(root, 'note', 'study')).bytes
  } finally { await rm(root, { recursive: true, force: true }) }
}

async function fakePeer(info: Record<string, unknown>, advertisedSize?: number, corrupt = false, stall: boolean | 'requests' = false, file?: Buffer) {
  const metadata = Buffer.from(bencode.encode(info))
  const hash = createHash('sha1').update(metadata).digest('hex')
  const sockets = new Set<net.Socket>()
  let requests = 0
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket))
    const wire = new Wire()
    wire.on('error', () => {})
    class Extension {
      onMessage(input: Uint8Array) {
        const message = bencode.decode(input)
        if (message.msg_type === 0) {
          const payload = Buffer.from(metadata)
          if (corrupt) payload[payload.length - 1] ^= 1
          wire.extended('ut_metadata', Buffer.concat([Buffer.from(bencode.encode({ msg_type: 1, piece: 0, total_size: metadata.length })), payload]))
        }
      }
    }
    Object.assign(Extension.prototype, { name: 'ut_metadata' })
    wire.use(Extension)
    wire.on('interested', () => { if (stall !== true) wire.unchoke() })
    wire.on('request', (index: number, offset: number, length: number, respond: (err: null, data: Buffer) => void) => {
      requests++
      if (stall !== 'requests') respond(null, file ? file.subarray(index * Number(info['piece length']) + offset, index * Number(info['piece length']) + offset + length) : Buffer.alloc(length, 1))
    })
    wire.extendedHandshake.metadata_size = advertisedSize ?? metadata.length
    socket.pipe(wire).pipe(socket)
    wire.on('handshake', () => wire.handshake(hash, randomBytes(20)))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as net.AddressInfo).port
  return { hash, port, requests: () => requests, connections: () => sockets.size, close: () => new Promise<void>(resolve => { for (const socket of sockets) socket.destroy(); server.close(() => resolve()) }) }
}

describe('torrent receiving', () => {
  it('does not connect to local or reserved DHT peers', () => {
    for (const host of ['127.0.0.1', '10.0.0.1', '100.64.0.1', '169.254.1.1', '172.16.1.1', '192.168.1.1', '192.0.2.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '::1', 'example.com']) {
      expect(publicPeer({ host, port: 1234 })).toBe(false)
    }
    expect(publicPeer({ host: '8.8.8.8', port: 1234 })).toBe(true)
    expect(publicPeer({ host: '8.8.8.8', port: 0 })).toBe(false)
  })
  it('discovers and receives synthetic Markdown through a localhost DHT lookup and closes its DHT', async () => {
    const bytes = await study()
    const pieceLength = 16384
    const info = { name: 'note.md', length: bytes.length, 'piece length': pieceLength, pieces: createHash('sha1').update(bytes).digest() }
    const peer = await fakePeer(info, undefined, false, false, bytes)
    const bootstrap = new DHT({ bootstrap: false })
    bootstrap.on('error', () => {})
    await new Promise<void>(resolve => bootstrap.listen(0, '127.0.0.1', resolve))
    const bootstrapPort = bootstrap.address().port
    const announcer = new DHT({ bootstrap: [{ host: '127.0.0.1', port: bootstrapPort }] })
    announcer.on('error', () => {})
    await new Promise<void>(resolve => announcer.listen(0, '127.0.0.1', resolve))
    await new Promise<void>((resolve, reject) => announcer.announce(peer.hash, peer.port, (error: Error | null) => error ? reject(error) : resolve()))
    let downloadDht: { destroyed: boolean; on: (event: string, listener: () => void) => void } | undefined
    let downloadDhtClosed = false
    const incoming = new TorrentDownloads({ testDht: { bootstrap: [{ host: '127.0.0.1', port: bootstrapPort }], onCreated(dht) { downloadDht = dht; dht.on('close', () => { downloadDhtClosed = true }) } } })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${peer.hash}`)
      await until(() => ['ready', 'error'].includes(incoming.status(id)?.status ?? ''), 15000)
      expect(incoming.status(id)?.status).toBe('ready')
      expect(peer.requests()).toBeGreaterThan(0)
      expect(await incoming.preview(id)).toMatchObject({ status: 'ready', title: 'Synthetic research' })
      await until(() => downloadDhtClosed)
      expect(downloadDht).toMatchObject({ destroyed: true })
      await until(() => peer.connections() === 0)
      incoming.cancel(id)
      downloadDht = undefined; downloadDhtClosed = false
      const cancelled = incoming.start(`magnet:?xt=urn:btih:${peer.hash}`).id
      await until(() => !!downloadDht)
      incoming.cancel(cancelled)
      await until(() => downloadDhtClosed)
      expect(downloadDht).toMatchObject({ destroyed: true })
    } finally {
      await new Promise<void>(resolve => announcer.destroy(resolve))
      await new Promise<void>(resolve => bootstrap.destroy(resolve))
      await peer.close()
    }
  }, 20000)
  it('screens before preview and approves the same bytes once, without uploading metadata or pieces', async () => {
    const bytes = await study()
    const { client, torrent, port } = await seed(bytes)
    const screen = vi.spyOn(shared, 'screenSharedMarkdown')
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
    let metadataData = 0, pieceData = 0, metadataReject = 0
    torrent.on('wire', (wire: any) => {
      wire.on('piece', () => { pieceData++ })
      let probedAfterMetadata = false
      wire.on('request', () => {
        if (!probedAfterMetadata) {
          probedAfterMetadata = true
          wire.extended('ut_metadata', { msg_type: 0, piece: 0 })
          wire._message(6, [0, 0, 16], null)
        }
      })
      wire.on('extended', (name: string, data: Uint8Array) => {
        if (name !== 'ut_metadata') return
        try { const msg = bencode.decode(data); if (msg.msg_type === 1) metadataData++; if (msg.msg_type === 2) metadataReject++ } catch { /* ignore */ }
      })
      wire.on('extended', (name: string) => {
        if (name === 'handshake') {
          wire.extended('ut_metadata', { msg_type: 0, piece: 0 })
          wire._message(6, [0, 0, 16], null)
        }
      })
    })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
      expect(await incoming.preview(id)).toMatchObject({ status: 'error' })
      await until(() => ['ready', 'error'].includes(incoming.status(id)?.status ?? ''))
      expect(incoming.status(id)?.status).toBe('ready')
      expect(await incoming.preview(id)).toMatchObject({ status: 'ready', title: 'Synthetic research' })
      expect(metadataReject).toBeGreaterThanOrEqual(2)
      expect(metadataData).toBe(0)
      expect(pieceData).toBe(0)
      const result = await incoming.approve(id, async actual => { expect(actual.equals(bytes)).toBe(true); return 'saved' })
      expect(result).toEqual({ status: 'approved', result: 'saved' })
      expect(screen).toHaveBeenCalledTimes(2)
      expect(incoming.status(id)).toBeNull()
      expect(await incoming.approve(id, async () => 'again')).toMatchObject({ status: 'error' })
    } finally { screen.mockRestore(); await close(client) }
  }, 20000)
  it('refuses PDFs, Word files, malformed documents, and sensitive Markdown before preview', async () => {
    const header = `---\n${JSON.stringify({ hypothesis: 1, kind: 'note', title: 'Private title' })}\n---\n\n`
    for (const [bytes, name] of [
      [Buffer.from('%PDF-1.4 synthetic'), 'paper.pdf'],
      [Buffer.from('PK\x03\x04 synthetic Word document'), 'paper.docx'],
      [Buffer.from('PK\x03\x04 disguised Word document'), 'note.md'],
      [Buffer.from('not a shared document'), 'note.md'],
      [Buffer.from(`${header}Patient MRN: ABC123\n`), 'note.md'],
      [Buffer.from(`${header}Synthetic content.\n`), 'paper.md'],
    ] as const) {
      const { client, torrent, port } = await seed(bytes, name)
      const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
      try {
        const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
        await until(() => incoming.status(id)?.status === 'error')
        expect(await incoming.preview(id)).toEqual({ status: 'error', message: 'This torrent could not be received and screened.' })
        expect(await incoming.approve(id, async () => 'unexpected')).toMatchObject({ status: 'error' })
        incoming.cancel(id)
      } finally { await close(client) }
    }
  }, 20000)
  it('rejects non-Markdown metadata and limits simultaneous jobs', async () => {
    const { client, torrent, port } = await seed(await study(), 'synthetic.txt')
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
    try {
      const magnet = `magnet:?xt=urn:btih:${torrent.infoHash}`
      const id = incoming.start(magnet).id
      await until(() => incoming.status(id)?.status === 'error')
      const a = incoming.start(magnet).id, b = incoming.start(magnet).id
      expect(() => incoming.start(magnet)).toThrow(/Too many/)
      incoming.cancel(id); incoming.cancel(a); incoming.cancel(b)
      expect(() => incoming.start('magnet:?xt=urn:btih:bad')).toThrow()
    } finally { await close(client) }
  }, 20000)
  it('rejects oversized, private, malformed, or hash-mismatched metadata before requesting file data', async () => {
    const base = { name: 'note.md', length: 100, 'piece length': 16384, pieces: Buffer.alloc(20) }
    for (const [info, size, corrupt] of [
      [{ ...base, length: 20 * 1024 * 1024 + 1 }, undefined, false],
      [{ ...base, private: 1 }, undefined, false],
      [{ ...base, pieces: Buffer.alloc(21) }, undefined, false],
      [base, 65537, false],
      [base, undefined, true],
    ] as const) {
      const peer = await fakePeer(info, size, corrupt)
      const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: peer.port }], disableDht: true })
      try {
        const { id } = incoming.start(`magnet:?xt=urn:btih:${peer.hash}`)
        await until(() => incoming.status(id)?.status === 'error')
        expect(await incoming.preview(id)).toMatchObject({ status: 'error' })
        expect(peer.requests()).toBe(0)
        incoming.cancel(id)
      } finally { await peer.close() }
    }
  }, 20000)
  it('rejects a file piece that does not match its metadata hash', async () => {
    const peer = await fakePeer({ name: 'note.md', length: 100, 'piece length': 16384, pieces: Buffer.alloc(20) })
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: peer.port }], disableDht: true })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${peer.hash}`)
      await until(() => incoming.status(id)?.status === 'error')
      expect(peer.requests()).toBeGreaterThan(0)
      expect(await incoming.preview(id)).toMatchObject({ status: 'error' })
    } finally { await peer.close() }
  })
  it('closes an active peer connection on cancellation', async () => {
    let connected = false, closed = false
    const server = net.createServer(socket => { connected = true; socket.on('close', () => { closed = true }); socket.resume() })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: (server.address() as net.AddressInfo).port }], disableDht: true })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${'1'.repeat(40)}`)
      await until(() => connected)
      incoming.cancel(id)
      await until(() => closed)
      expect(incoming.status(id)).toBeNull()
    } finally { await new Promise<void>(resolve => server.close(() => resolve())) }
  })
  it('tries another peer after an offline peer and does not cancel an import once its callback begins', async () => {
    const unavailable = net.createServer()
    await new Promise<void>(resolve => unavailable.listen(0, '127.0.0.1', resolve))
    const unusedPort = (unavailable.address() as net.AddressInfo).port
    await new Promise<void>(resolve => unavailable.close(() => resolve()))
    const { client, torrent, port } = await seed(await study())
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: unusedPort }, { host: '127.0.0.1', port }], disableDht: true })
    let finish!: () => void, entered = false
    const wait = new Promise<void>(resolve => { finish = resolve })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
      await until(() => incoming.status(id)?.status === 'ready')
      const approval = incoming.approve(id, async (_bytes, canProceed) => {
        entered = true
        await wait
        expect(canProceed()).toBe(true)
        return 'committed'
      })
      await until(() => entered)
      incoming.cancel(id)
      finish()
      expect(await approval).toEqual({ status: 'approved', result: 'committed' })
      expect(incoming.status(id)).toBeNull()
    } finally { finish(); await close(client) }
  }, 20000)
  it('moves to another peer if the first stalls before unchoking or answering a request', async () => {
    const { client, torrent, port } = await seed(await study())
    const info = bencode.decode(torrent.torrentFile).info
    try {
      for (const mode of [true, 'requests'] as const) {
        const stalled = await fakePeer(info, undefined, false, mode)
        try {
          expect(stalled.hash).toBe(torrent.infoHash)
          const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port: stalled.port }, { host: '127.0.0.1', port }], disableDht: true, testPeerTimeoutMs: 100 })
          const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
          await until(() => ['ready', 'error'].includes(incoming.status(id)?.status ?? ''))
          expect(incoming.status(id)?.status).toBe('ready')
          if (mode === 'requests') expect(stalled.requests()).toBeGreaterThan(0)
          incoming.cancel(id)
        } finally { await stalled.close() }
      }
    } finally { await close(client) }
  }, 20000)
  it('does not invoke the approval callback if rescreening fails', async () => {
    const { client, torrent, port } = await seed(await study())
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
      await until(() => incoming.status(id)?.status === 'ready')
      const screen = vi.spyOn(shared, 'screenSharedMarkdown').mockImplementationOnce(() => { throw new Error('refused') })
      const callback = vi.fn(async () => 'unexpected')
      try {
        expect(await incoming.approve(id, callback)).toMatchObject({ status: 'error' })
        expect(callback).not.toHaveBeenCalled()
      } finally { screen.mockRestore() }
    } finally { await close(client) }
  }, 20000)

  it('cancels an approval before its screening starts', async () => {
    const { client, torrent, port } = await seed(await study())
    const incoming = new TorrentDownloads({ testPeers: [{ host: '127.0.0.1', port }], disableDht: true })
    try {
      const { id } = incoming.start(`magnet:?xt=urn:btih:${torrent.infoHash}`)
      await until(() => incoming.status(id)?.status === 'ready')
      const callback = vi.fn(async () => 'unexpected')
      const approval = incoming.approve(id, callback)
      incoming.cancel(id)
      expect(await approval).toMatchObject({ status: 'error' })
      expect(callback).not.toHaveBeenCalled()
    } finally { await close(client) }
  }, 20000)

})
