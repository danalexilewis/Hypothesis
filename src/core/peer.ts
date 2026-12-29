import { X509Certificate, randomBytes } from 'node:crypto'
import { createServer, connect, type Server, type TLSSocket } from 'node:tls'
import type { Socket } from 'node:net'
import * as selfsigned from 'selfsigned'
import { MAX_SHARED_MARKDOWN_BYTES, prepareSharedMarkdown, saveSharedMarkdown, screenSharedMarkdown, type SharedMarkdown } from './shared-markdown'

const MAX_FRAME = Math.ceil(MAX_SHARED_MARKDOWN_BYTES * 4 / 3) + 8192
const fingerprint = (cert: string) => new X509Certificate(cert).fingerprint256
const certValid = (pem: unknown): pem is string => typeof pem === 'string' && pem.length < 16_384 && /^-----BEGIN CERTIFICATE-----/.test(pem)
type Item = { bytes: Buffer; document: SharedMarkdown; previewed: boolean }

/** Each identity exists only in memory and peers authenticate pinned certificates with TLS. */
export class PrivatePeer {
  private creating = false
  private identity: { key: string; certificate: string } | null = null
  private server: Server | null = null
  private sockets = new Set<Socket>()
  private approving = new Set<string>()
  private incoming = new Map<string, Item>()
  private rejected = new Map<string, { item: Item; expires: number; timer: ReturnType<typeof setTimeout> }>()
  private generation = 0
  private address: { host: string; port: number } | null = null
  constructor(private readonly root: string) {}

  async createIdentity() {
    if (this.identity || this.server || this.creating) throw new Error('Stop the existing identity first.')
    const generation = this.generation
    this.creating = true
    // The generated key and certificate exist only in this process.
    let key: string
    let certificate: string
    try {
      const now = Date.now()
      const generated = await selfsigned.generate([{ name: 'commonName', value: 'hypothesis-peer' }], {
        keyType: 'ec', curve: 'P-256', algorithm: 'sha256',
        notBeforeDate: new Date(now - 60_000),
        notAfterDate: new Date(now + 30 * 24 * 60 * 60_000),
        extensions: [
          // Each self-signed identity is its own trust anchor. Some TLS stacks
          // require CA and certificate-signing usage even for a pinned leaf.
          // Exact certificate fingerprints are still enforced on both peers.
          { name: 'basicConstraints', cA: true, critical: true },
          { name: 'keyUsage', digitalSignature: true, keyCertSign: true, critical: true },
          { name: 'extKeyUsage', serverAuth: true, clientAuth: true },
          { name: 'subjectAltName', altNames: [{ type: 2, value: 'hypothesis-peer' }] },
        ],
      })
      key = generated.private
      certificate = generated.cert
    } catch { throw new Error('Unable to create a private identity.') } finally { this.creating = false }
    if (!key || !certificate || generation !== this.generation) throw new Error('Unable to create a private identity.')
    this.identity = { key, certificate }
    return { certificate, fingerprint: fingerprint(certificate) }
  }

  status() {
    return { active: !!this.server, certificate: this.identity?.certificate ?? null, fingerprint: this.identity ? fingerprint(this.identity.certificate) : null, address: this.address, incoming: [...this.incoming].map(([id, item]) => ({ id, kind: item.document.kind })) }
  }

  async start(host: string, port: number, allowedCertificates: string[]) {
    if (!this.identity || this.server) throw new Error('Create an identity before starting.')
    if (typeof host !== 'string' || !host || host.length > 255 || !Number.isInteger(port) || port < 0 || port > 65535 || !Array.isArray(allowedCertificates) || !allowedCertificates.length || allowedCertificates.length > 20 || !allowedCertificates.every(certValid)) throw new Error('Provide an address and at least one recipient certificate.')
    const allowed = new Set(allowedCertificates.map(fingerprint))
    const generation = ++this.generation
    const server = createServer({ key: this.identity.key, cert: this.identity.certificate, ca: allowedCertificates, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.3', handshakeTimeout: 10_000 }, socket => {
      if (generation !== this.generation || !socket.authorized || !allowed.has(socket.getPeerCertificate().fingerprint256)) return socket.destroy()
      this.sockets.add(socket)
      socket.on('error', () => {})
      socket.on('close', () => this.sockets.delete(socket))
      socket.setTimeout(30_000, () => socket.destroy())
      void this.receive(socket, generation)
    })
    server.maxConnections = 4
    server.on('connection', socket => {
      this.sockets.add(socket)
      socket.on('error', () => {})
      socket.on('close', () => this.sockets.delete(socket))
    })
    server.on('tlsClientError', () => {})
    server.on('error', () => {})
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => { server.removeListener('error', reject); resolve() })
    })
    if (generation !== this.generation) { server.close(); throw new Error('Sharing stopped.') }
    this.server = server
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error('Unable to start sharing.')
    this.address = { host, port: addr.port }
    return this.status()
  }

  stop() {
    ++this.generation
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
    this.server?.close()
    this.server = null
    this.address = null
    this.identity = null
    this.incoming.clear()
    for (const rejected of this.rejected.values()) clearTimeout(rejected.timer)
    this.rejected.clear()
  }

  private async receive(socket: TLSSocket, generation: number) {
    try {
      const frame = await readFrame(socket)
      const data = JSON.parse(frame) as Record<string, unknown>
      if (generation !== this.generation || this.incoming.size + this.rejected.size >= 4) throw new Error('Unavailable')
      if (data.kind !== 'markdown' || typeof data.data !== 'string' || !data.data.length || data.data.length > Math.ceil(MAX_SHARED_MARKDOWN_BYTES * 4 / 3) + 4 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.data)) throw new Error('Invalid')
      const bytes = Buffer.from(data.data, 'base64')
      if (!bytes.length || bytes.length > MAX_SHARED_MARKDOWN_BYTES || bytes.toString('base64') !== data.data) throw new Error('Invalid')
      const document = screenSharedMarkdown(bytes)
      const item: Item = { bytes, document, previewed: false }
      if (generation !== this.generation || this.incoming.size + this.rejected.size >= 4 || socket.destroyed) throw new Error('Unavailable')
      this.incoming.set(randomBytes(16).toString('hex'), item)
      socket.end('{"ok":true}\n')
    } catch { if (!socket.destroyed) socket.end('{"ok":false}\n') }
  }

  async preview(id: string) {
    const item = this.incoming.get(id)
    const generation = this.generation
    if (!this.server || !item) throw new Error('Item unavailable.')
    const document = screenSharedMarkdown(item.bytes)
    if (generation !== this.generation || this.incoming.get(id) !== item) throw new Error('Item unavailable.')
    item.previewed = true
    return { ...document, ...(document.kind === 'paper' ? { abstract: null } : {}) }
  }

  async approve(id: string, title?: string) {
    const item = this.incoming.get(id)
    const generation = this.generation
    if (!this.server || !item?.previewed || this.approving.has(id)) throw new Error('Preview this item first.')
    if (title !== undefined && title !== item.document.title) throw new Error('The document title cannot be changed during transfer.')
    this.approving.add(id)
    try {
      screenSharedMarkdown(item.bytes)
      if (generation !== this.generation || !this.server || this.incoming.get(id) !== item) throw new Error('Item unavailable.')
      const result = await saveSharedMarkdown(this.root, item.bytes, () => generation === this.generation && !!this.server && this.incoming.get(id) === item)
      this.incoming.delete(id)
      return result
    } finally { this.approving.delete(id) }
  }

  reject(id: string) {
    const item = this.incoming.get(id)
    if (!this.server || !item || this.approving.has(id)) throw new Error('Item unavailable.')
    this.incoming.delete(id)
    const expires = Date.now() + 10_000
    const timer = setTimeout(() => this.rejected.delete(id), 10_000)
    timer.unref()
    this.rejected.set(id, { item, expires, timer })
    return { undoUntil: new Date(expires).toISOString() }
  }

  undoReject(id: string) {
    const entry = this.rejected.get(id)
    if (!this.server || !entry || entry.expires <= Date.now()) throw new Error('Undo is no longer available.')
    clearTimeout(entry.timer)
    this.rejected.delete(id)
    this.incoming.set(id, entry.item)
  }

  async send(host: string, port: number, recipientCertificate: string, kind: 'paper' | 'note', id: string) {
    const identity = this.identity
    const generation = this.generation
    if (!this.server || !identity || typeof host !== 'string' || !host || host.length > 255 || !Number.isInteger(port) || port < 1 || port > 65535 || !certValid(recipientCertificate) || typeof id !== 'string' || id.length > 500) throw new Error('Sharing is not available.')
    const pin = fingerprint(recipientCertificate)
    if (kind !== 'paper' && kind !== 'note') throw new Error('Unknown item.')
    const document = await prepareSharedMarkdown(this.root, kind, id)
    const payload = { kind: 'markdown', data: document.bytes.toString('base64') }
    if (!this.server || generation !== this.generation) throw new Error('Sharing stopped.')
    const socket = connect({ host, port, key: identity.key, cert: identity.certificate, ca: recipientCertificate, rejectUnauthorized: true, minVersion: 'TLSv1.3', servername: 'hypothesis-peer', checkServerIdentity: (_host, cert) => cert.fingerprint256 === pin ? undefined : new Error('Recipient mismatch') })
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.setTimeout(30_000, () => socket.destroy())
    try {
      await waitSecure(socket)
      if (generation !== this.generation || !this.server || socket.getPeerCertificate().fingerprint256 !== pin) throw new Error('Recipient mismatch')
      socket.write(JSON.stringify(payload) + '\n')
      const reply = JSON.parse(await readFrame(socket)) as { ok?: boolean }
      if (!reply.ok) throw new Error('The recipient did not accept this item.')
    } finally { socket.destroy() }
  }
}

function waitSecure(socket: TLSSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => { socket.off('secureConnect', ready); socket.off('error', failed); socket.off('close', failed) }
    const ready = () => { cleanup(); resolve() }
    const failed = () => { cleanup(); reject(new Error('Connection failed.')) }
    socket.once('secureConnect', ready)
    socket.once('error', failed)
    socket.once('close', failed)
  })
}

function readFrame(socket: TLSSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let length = 0
    const done = (error?: Error, value?: string) => {
      socket.off('data', data); socket.off('error', fail); socket.off('close', closed)
      if (error) reject(error); else resolve(value!)
    }
    const fail = () => done(new Error('Connection failed.'))
    const closed = () => done(new Error('Connection closed.'))
    const data = (chunk: Buffer) => {
      length += chunk.length
      if (length > MAX_FRAME) return done(new Error('Item too large.'))
      const newline = chunk.indexOf(10)
      if (newline < 0) { chunks.push(chunk); return }
      chunks.push(chunk.subarray(0, newline))
      done(undefined, Buffer.concat(chunks).toString('utf8'))
    }
    socket.on('data', data); socket.once('error', fail); socket.once('close', closed)
  })
}
