import { randomBytes } from 'node:crypto'
// @ts-expect-error no bundled declarations
import WebTorrent from 'webtorrent'
// @ts-expect-error no bundled declarations
import MemoryChunkStore from 'memory-chunk-store'
import { prepareSharedMarkdown } from './shared-markdown'

export type PublicShare = { id: string; kind: 'paper' | 'note'; itemId: string; title: string; audience: 'public'; status: 'preparing' | 'starting' | 'active'; magnet: string | null; peers: number; uploaded: number }
type Client = { torrentPort: number; seed: (bytes: Buffer, opts: Record<string, unknown>, callback: (torrent: Torrent) => void) => Torrent; on: (event: string, fn: (...args: any[]) => void) => void; destroy: (callback: (err?: Error) => void) => void }
type Torrent = { infoHash?: string; numPeers: number; uploaded: number; done: boolean; on: (event: string, fn: (...args: any[]) => void) => void }
type Entry = { view: PublicShare; client?: Client; torrent?: Torrent }
const MAX_SHARES = 4

/** A separate, opt-in public service. Nothing is persisted or started at construction. */
export class PublicTorrentService {
  private entries = new Map<string, Entry>()
  constructor(private readonly root: string, private readonly options: { dht?: boolean; onClient?: (client: Client) => void } = {}) {}
  list(): PublicShare[] {
    return [...this.entries.values()].map(({ view, torrent }) => ({ ...view, peers: torrent?.numPeers ?? 0, uploaded: torrent?.uploaded ?? 0 }))
  }
  async start(kind: 'paper' | 'note', itemId: string, audience: 'public'): Promise<PublicShare> {
    if (audience !== 'public' || !['paper', 'note'].includes(kind) || typeof itemId !== 'string') throw new Error('Choose an item and public audience explicitly.')
    if (this.entries.size >= MAX_SHARES) throw new Error('Stop an existing public share before starting another.')
    const id = randomBytes(16).toString('hex')
    const entry: Entry = { view: { id, kind, itemId, title: '', audience, status: 'preparing', magnet: null, peers: 0, uploaded: 0 } }
    this.entries.set(id, entry)
    try {
      const snapshot = await prepareSharedMarkdown(this.root, kind, itemId)
      if (!this.entries.has(id)) throw new Error('Sharing was stopped.')
      entry.view.title = snapshot.title
      const client: Client = new WebTorrent({ dht: this.options.dht !== false, tracker: false, lsd: false, utp: false, natUpnp: false, natPmp: false, maxConns: 32 })
      entry.client = client
      this.options.onClient?.(client)
      const fail = () => { void this.stop(id).catch(() => undefined) }
      client.on('error', fail)
      entry.view.status = 'starting'
      const torrent = client.seed(snapshot.bytes, { name: snapshot.name, store: MemoryChunkStore, storeCacheSlots: 0, announce: [], private: false }, () => {
        if (this.entries.has(id)) entry.view.status = 'active'
      })
      entry.torrent = torrent
      torrent.on('error', fail)
      torrent.on('infoHash', () => { if (torrent.infoHash && this.entries.has(id)) entry.view.magnet = `magnet:?xt=urn:btih:${torrent.infoHash}` })
      torrent.on('done', () => { if (this.entries.has(id)) entry.view.status = 'active' })
      return { ...entry.view }
    } catch (error) {
      await this.stop(id).catch(() => undefined)
      throw error
    }
  }
  async stop(id: string): Promise<void> {
    const entry = this.entries.get(id)
    if (!entry) throw new Error('This public share is no longer active.')
    this.entries.delete(id)
    if (entry.client) await new Promise<void>((resolve, reject) => entry.client!.destroy((error) => error ? reject(error) : resolve()))
  }
  async stopAll(): Promise<void> { await Promise.all([...this.entries.keys()].map((id) => this.stop(id))) }
}
