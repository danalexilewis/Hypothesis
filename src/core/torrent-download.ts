import { createHash, randomBytes } from 'node:crypto'
import net from 'node:net'
// @ts-expect-error no upstream types
import Wire from 'bittorrent-protocol'
// @ts-expect-error no upstream types
import DHT from 'bittorrent-dht'
// @ts-expect-error no upstream types
import bencode from 'bencode'
import { MAX_SHARED_MARKDOWN_BYTES, screenSharedMarkdown, type SharedMarkdown } from './shared-markdown'
import { LibraryBusyError } from './library-mutation'

const MAX_METADATA = 64 * 1024
const MAX_PIECES = 2048
const BLOCK = 16 * 1024
const DEADLINE = 2 * 60_000
const TTL = 15 * 60_000
const GENERIC = 'This torrent could not be received and screened.'
type Ready = { status: 'ready' } & SharedMarkdown
type View = { status: 'downloading' | 'screening' | 'ready' | 'error'; progress: number }
type Job = { view: View; bytes?: Buffer; screen?: Ready; active: boolean; committing?: boolean; timer: NodeJS.Timeout; controller: AbortController; cleanup?: () => void }
type Peer = { host: string; port: number }

// Accept a selected v1 identifier only. Ignore every other magnet field.
function infoHash(magnet: string): string {
  if (typeof magnet !== 'string' || magnet.length > 4096) throw new Error(GENERIC)
  let url: URL
  try { url = new URL(magnet) } catch { throw new Error(GENERIC) }
  if (url.protocol !== 'magnet:') throw new Error(GENERIC)
  const xt = url.searchParams.getAll('xt')
  if (xt.length !== 1 || !/^urn:btih:[0-9a-f]{40}$/i.test(xt[0])) throw new Error(GENERIC)
  return xt[0].slice(9).toLowerCase()
}

// Peer endpoints from DHT are IPv4 only. Reject special-use ranges conservatively.
export function publicPeer(peer: Peer): boolean {
  if (net.isIP(peer.host) !== 4 || !Number.isInteger(peer.port) || peer.port < 1 || peer.port > 65535) return false
  const [a, b, c] = peer.host.split('.').map(Number)
  if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99) ||
        (b === 31 && c === 196) || (b === 52 && c === 193) || (b === 175 && c === 48))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113)) return false
  return true
}
function hash(bytes: Uint8Array) { return createHash('sha1').update(bytes).digest('hex') }
function parseInfo(raw: Buffer, expected: string) {
  if (hash(raw) !== expected) throw new Error(GENERIC)
  const info = bencode.decode(raw)
  // Reject noncanonical encodings, duplicate keys, malformed lengths and ambiguous forms.
  if (!info || typeof info !== 'object' || !Buffer.from(bencode.encode(info)).equals(raw) ||
      info.files !== undefined || info['file tree'] !== undefined || info['meta version'] !== undefined ||
      info.private !== undefined && info.private !== 0 || !Number.isSafeInteger(info.length) || info.length < 1 || info.length > MAX_SHARED_MARKDOWN_BYTES ||
      !Number.isSafeInteger(info['piece length']) || info['piece length'] < BLOCK || info['piece length'] > 1024 * 1024 ||
      !(info.name instanceof Uint8Array) || !['paper.md', 'note.md'].includes(Buffer.from(info.name).toString('utf8')) ||
      !(info.pieces instanceof Uint8Array)) throw new Error(GENERIC)
  const count = Math.ceil(info.length / info['piece length'])
  if (count > MAX_PIECES || info.pieces.length !== count * 20) throw new Error(GENERIC)
  return { length: info.length as number, pieceLength: info['piece length'] as number, hashes: Buffer.from(info.pieces), name: Buffer.from(info.name).toString('utf8') }
}

/** Localhost peers are a test-only constructor hook, never accepted by start(). */
export class TorrentDownloads {
  private jobs = new Map<string, Job>()
  constructor(private readonly options: {
    testPeers?: Peer[]; disableDht?: boolean; testPeerTimeoutMs?: number
    testDht?: { bootstrap: Peer[]; onCreated?: (dht: { destroyed: boolean; on: (event: string, listener: () => void) => void }) => void }
  } = {}) {}

  start(magnet: string): { id: string } {
    const hash = infoHash(magnet)
    if (this.jobs.size >= 3) throw new Error('Too many downloads are open.')
    const id = randomBytes(24).toString('hex')
    const job: Job = { active: true, controller: new AbortController(), view: { status: 'downloading', progress: 0 }, timer: setTimeout(() => this.fail(id), DEADLINE) }
    job.timer.unref?.()
    this.jobs.set(id, job)
    queueMicrotask(() => { if (job.active) void this.receive(id, hash) })
    return { id }
  }
  status(id: string): View | null { const job = this.jobs.get(id); return job ? { ...job.view } : null }
  async preview(id: string): Promise<Ready | { status: 'error'; message: string }> {
    const job = this.jobs.get(id)
    return job?.active && job.view.status === 'ready' && job.screen ? { ...job.screen } : { status: 'error', message: GENERIC }
  }
  async approve<T>(id: string, callback: (bytes: Buffer, canProceed: () => boolean) => Promise<T>): Promise<{ status: 'approved'; result: T } | { status: 'error'; message: string }> {
    const job = this.jobs.get(id)
    if (!job?.active || job.view.status !== 'ready' || !job.bytes) return { status: 'error', message: GENERIC }
    job.view = { status: 'screening', progress: 1 }
    const snapshot = Buffer.from(job.bytes)
    try {
      // Yield so a cancellation immediately following approval can still prevent a commit.
      await Promise.resolve()
      if (!job.active) return { status: 'error', message: GENERIC }
      const screened = screenSharedMarkdown(Buffer.from(snapshot))
      if (!job.active || screened.kind !== job.screen?.kind) { this.cancel(id); return { status: 'error', message: GENERIC } }
      // Once the callback starts, its result is authoritative; cancel cannot undo a commit.
      job.committing = true
      clearTimeout(job.timer)
      job.bytes = undefined
      const result = await callback(Buffer.from(snapshot), () => job.active)
      job.committing = false
      this.cancel(id)
      return { status: 'approved', result }
    } catch (error) { job.committing = false; this.cancel(id); return { status: 'error', message: error instanceof LibraryBusyError ? error.message : GENERIC } }
  }
  cancel(id: string): void {
    const job = this.jobs.get(id)
    if (!job || job.committing) return
    job.active = false
    job.controller.abort()
    clearTimeout(job.timer)
    job.cleanup?.()
    job.bytes = undefined
    job.screen = undefined
    this.jobs.delete(id)
  }
  private fail(id: string) {
    const job = this.jobs.get(id)
    if (!job?.active) return
    job.active = false
    job.controller.abort()
    job.cleanup?.(); job.cleanup = undefined; job.bytes = undefined; job.screen = undefined
    job.view = { status: 'error', progress: 0 }
    clearTimeout(job.timer)
    job.timer = setTimeout(() => this.cancel(id), TTL); job.timer.unref?.()
  }
  private async receive(id: string, expected: string) {
    const job = this.jobs.get(id)!
    let dht: any, currentWire: any, currentSocket: net.Socket | undefined, peerTimer: NodeJS.Timeout | undefined
    let selected = false, generation = 0, attempts = 0
    const queue: Peer[] = [], seen = new Set<string>()
    const closePeer = () => {
      generation++; selected = false; clearTimeout(peerTimer)
      currentSocket?.destroy(); currentWire?.destroy()
      currentSocket = undefined; currentWire = undefined
    }
    const close = () => { closePeer(); dht?.destroy() }
    job.cleanup = close
    const pump = () => {
      if (!job.active || selected) return
      if (attempts >= 8) { this.fail(id); return }
      const next = queue.shift()
      if (next) connect(next)
      else if (this.options.disableDht || this.options.testPeers?.length) this.fail(id)
    }
    const enqueue = (peer: Peer) => {
      const key = `${peer.host}:${peer.port}`
      if (seen.has(key) || seen.size >= 32) return
      seen.add(key); queue.push(peer); pump()
    }
    const connect = (peer: Peer) => {
      if (selected || !job.active) return
      selected = true; attempts++
      const token = ++generation
      const socket = net.createConnection(peer.port, peer.host)
      const wire = new Wire()
      currentSocket = socket; currentWire = wire
      const peerFailed = () => {
        if (!job.active || token !== generation || job.view.status !== 'downloading') return
        closePeer(); job.view.progress = 0; pump()
      }
      const refreshPeerTimer = () => {
        clearTimeout(peerTimer)
        const testTimeout = this.options.testPeers?.length ? this.options.testPeerTimeoutMs : undefined
        const timeout = Number.isSafeInteger(testTimeout) ? Math.max(10, Math.min(15_000, testTimeout!)) : 15_000
        peerTimer = setTimeout(peerFailed, timeout); peerTimer.unref?.()
      }
      refreshPeerTimer()
      socket.on('error', peerFailed)
      socket.on('close', peerFailed)
      wire.on('error', peerFailed)
      // Malformed extension handshakes in upstream must not escape into the process.
      const onExtended = wire._onExtended.bind(wire)
      wire._onExtended = (...args: unknown[]) => { try { onExtended(...args) } catch { peerFailed() } }
      const onMessage = wire._onMessage.bind(wire)
      wire._onMessage = (...args: unknown[]) => { try { onMessage(...args) } catch { peerFailed() } }
      socket.pipe(wire).pipe(socket)
      let metadata: Buffer | undefined, received = new Set<number>(), size = 0, metadataStarted = false, messages = 0
      class Metadata {
        onExtendedHandshake(h: any) {
          if (!Number.isSafeInteger(h?.metadata_size) || h.metadata_size < 1 || h.metadata_size > MAX_METADATA || metadataStarted ||
              !Number.isSafeInteger(wire.peerExtendedMapping.ut_metadata) || wire.peerExtendedMapping.ut_metadata < 1 || wire.peerExtendedMapping.ut_metadata > 255) { peerFailed(); return }
          metadataStarted = true
          size = h.metadata_size
          metadata = Buffer.alloc(size)
          for (let i = 0; i < Math.ceil(size / BLOCK); i++) wire.extended('ut_metadata', { msg_type: 0, piece: i })
        }
        onMessage(input: Uint8Array) {
          try {
            if (++messages > 32) throw new Error(GENERIC)
            const msg = bencode.decode(input)
            const offset = bencode.decode.position
            if (!msg || !Number.isSafeInteger(msg.piece) || msg.piece < 0 || msg.piece > 0x7fffffff) throw new Error(GENERIC)
            if (msg.msg_type === 0) { wire.extended('ut_metadata', { msg_type: 2, piece: msg.piece }); return }
            if (msg.msg_type !== 1 || !metadata || msg.total_size !== size || msg.piece >= Math.ceil(size / BLOCK) || received.has(msg.piece)) throw new Error(GENERIC)
            const part = input.subarray(offset)
            const expectedLength = Math.min(BLOCK, size - msg.piece * BLOCK)
            if (part.length !== expectedLength) throw new Error(GENERIC)
            metadata.set(part, msg.piece * BLOCK); received.add(msg.piece)
            if (received.size === Math.ceil(size / BLOCK)) {
              const info = parseInfo(metadata, expected)
              refreshPeerTimer()
              metadata = undefined
              void download(info)
            }
          } catch { peerFailed() }
        }
      }
      Object.assign(Metadata.prototype, { name: 'ut_metadata' })
      wire.use(Metadata)
      wire.on('handshake', (actual: string, _peer: string, extensions: any) => { if (actual !== expected || !extensions.extended) peerFailed() })
      wire.handshake(expected, randomBytes(20))
      const download = async (info: ReturnType<typeof parseInfo>) => {
        try {
          const bytes = Buffer.alloc(info.length)
          wire.interested()
          if (wire.peerChoking) await new Promise<void>((resolve, reject) => { wire.once('unchoke', resolve); socket!.once('close', () => reject(new Error(GENERIC))) })
          if (!job.active || token !== generation) return
          refreshPeerTimer()
          for (let i = 0; i < info.hashes.length / 20; i++) {
            const pieceSize = Math.min(info.pieceLength, info.length - i * info.pieceLength)
            const piece = Buffer.alloc(pieceSize)
            for (let offset = 0; offset < pieceSize; offset += BLOCK) {
              if (!job.active || token !== generation) return
              refreshPeerTimer()
              const length = Math.min(BLOCK, pieceSize - offset)
              const chunk = await new Promise<Uint8Array>((resolve, reject) => wire.request(i, offset, length, (err: Error | null, data: Uint8Array) => err ? reject(err) : resolve(data)))
              if (!job.active || token !== generation) return
              if (chunk.length !== length) throw new Error(GENERIC)
              piece.set(chunk, offset)
            }
            if (hash(piece) !== info.hashes.subarray(i * 20, i * 20 + 20).toString('hex')) throw new Error(GENERIC)
            bytes.set(piece, i * info.pieceLength)
            job.view.progress = Math.min(0.99, (i * info.pieceLength + pieceSize) / info.length)
          }
          job.view = { status: 'screening', progress: 1 }
          close(); job.cleanup = undefined
          const screened = screenSharedMarkdown(Buffer.from(bytes))
          if (!job.active) return
          if (`${screened.kind}.md` !== info.name) throw new Error(GENERIC)
          job.bytes = Buffer.from(bytes); job.screen = { status: 'ready', ...screened }; job.view = { status: 'ready', progress: 1 }
          clearTimeout(job.timer); job.timer = setTimeout(() => this.cancel(id), TTL); job.timer.unref?.()
        } catch {
          if (job.active && job.view.status === 'screening') this.fail(id)
          else if (job.active && token === generation) peerFailed()
        }
      }
    }
    try {
      if (this.options.testPeers?.length) {
        for (const peer of this.options.testPeers) {
          if (!net.isIP(peer.host) || !Number.isInteger(peer.port) || peer.port < 1 || peer.port > 65535) throw new Error(GENERIC)
          const key = `${peer.host}:${peer.port}`
          if (!seen.has(key) && seen.size < 32) { seen.add(key); queue.push(peer) }
        }
        pump()
      } else if (!this.options.disableDht) {
        const testDht = this.options.testDht
        if (testDht && (!testDht.bootstrap.length || testDht.bootstrap.length > 4 || testDht.bootstrap.some(peer => peer.host !== '127.0.0.1' || !Number.isInteger(peer.port) || peer.port < 1 || peer.port > 65535))) throw new Error(GENERIC)
        dht = new DHT({ maxPeers: 100, maxTables: 10, maxValues: 10, ...(testDht ? { bootstrap: testDht.bootstrap } : {}) })
        testDht?.onCreated?.(dht)
        dht.on('error', () => this.fail(id))
        dht.on('peer', (peer: Peer) => {
          if (testDht ? peer.host === '127.0.0.1' && Number.isInteger(peer.port) && peer.port > 0 && peer.port <= 65535 : publicPeer(peer)) enqueue(peer)
        })
        if (testDht) dht.listen(0, '127.0.0.1')
        dht.lookup(expected)
      } else throw new Error(GENERIC)
    } catch { this.fail(id) }
  }
}
