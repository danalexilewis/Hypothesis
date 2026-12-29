import { mkdtemp, rm, writeFile, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { PrivatePeer } from './peer'
import { saveNote, listNotes } from './notes'
import { minimalPdf } from './pdf-fixture'
import { importPdf } from './import'
import { emptyManifest, saveManifest, loadManifest } from './store'
import { connect } from 'node:tls'
import { prepareSharedMarkdown } from './shared-markdown'

const roots: string[] = []
const peers: PrivatePeer[] = []
afterEach(async () => { delete process.env.HYPOTHESIS_LAYOUT_PYTHON; delete process.env.HYPOTHESIS_LAYOUT_DIR; peers.splice(0).forEach(peer => peer.stop()); await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-peer-'))
  roots.push(root)
  const peer = new PrivatePeer(root)
  peers.push(peer)
  return { root, peer, identity: await peer.createIdentity() }
}

it('mutually authenticates peers and requires review before saving a note', async () => {
  const a = await setup(), b = await setup(), c = await setup()
  const aa = await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  await c.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const note = await saveNote(a.root, { title: 'Synthetic research note', body: 'A synthetic note about an observation.' })
  const wrongNote = await saveNote(c.root, { title: 'Synthetic wrong sender', body: 'A harmless test note.' })
  await expect(c.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', wrongNote.id)).rejects.toThrow()
  await expect(a.peer.send('127.0.0.1', bb.address!.port, c.identity.certificate, 'note', note.id)).rejects.toThrow()
  await a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', note.id)
  const incoming = b.peer.status().incoming
  expect(incoming).toHaveLength(1)
  await expect(b.peer.approve(incoming[0].id)).rejects.toThrow()
  expect(await listNotes(b.root)).toHaveLength(0)
  expect(await b.peer.preview(incoming[0].id)).toMatchObject({ kind: 'note', title: note.title })
  await b.peer.approve(incoming[0].id)
  expect(await listNotes(b.root)).toHaveLength(1)
  b.peer.stop()
  expect(b.peer.status().active).toBe(false)
  await expect(a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', note.id)).rejects.toThrow()
  expect(aa.active).toBe(true)
})

it('previews the complete paper before saving and rejects a PDF from an authenticated sender', async () => {
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const text = 'A synthetic study contains enough valid research text to be classified as a safe paper.'
  const pdf = path.join(a.root, 'paper.pdf')
  await writeFile(pdf, minimalPdf([text]))
  const imported = await importPdf({ root: a.root, pdfPath: pdf, manifest: emptyManifest(), now: '2026-12-27', approvedTitle: 'Shared title', approvedCitation: { url: 'https://example.org/study', publishedAt: '2024' }, layout: async () => ({ tool: 'pymupdf', version: 'test', title: 'Study', regions: [{ kind: 'body', page: 1, text }] }) })
  await saveManifest(a.root, { version: 1, documents: { [imported.document!.id]: imported.document! } })
  await a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'paper', imported.document!.id)
  const incoming = b.peer.status().incoming[0]
  expect(Object.keys((await loadManifest(b.root)).documents)).toHaveLength(0)
  await expect(b.peer.approve(incoming.id)).rejects.toThrow()
  expect(await b.peer.preview(incoming.id)).toMatchObject({ kind: 'paper', title: 'Shared title', body: expect.stringContaining(text), citation: { url: 'https://example.org/study', publishedAt: '2024' } })
  await expect(b.peer.approve(incoming.id, 'Edited shared title')).rejects.toThrow()
  const result = await b.peer.approve(incoming.id)
  expect(result).toMatchObject({ decision: 'added', title: 'Shared title' })
  const identity = (a.peer as unknown as { identity: { key: string; certificate: string } }).identity
  const socket = connect({ host: '127.0.0.1', port: bb.address!.port, key: identity.key, cert: identity.certificate, ca: b.identity.certificate, minVersion: 'TLSv1.3', servername: 'hypothesis-peer', checkServerIdentity: () => undefined })
  await new Promise<void>((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject) })
  socket.write(JSON.stringify({ kind: 'paper', title: 'Innocent', data: minimalPdf(['Clinic letter MRN ABC123']).toString('base64') }) + '\n')
  const response = await new Promise<string>((resolve, reject) => { socket.once('data', chunk => resolve(chunk.toString())); socket.once('error', reject) })
  expect(JSON.parse(response)).toEqual({ ok: false })
  expect(b.peer.status().incoming).toHaveLength(0)
  socket.destroy()
  const second = connect({ host: '127.0.0.1', port: bb.address!.port, key: identity.key, cert: identity.certificate, ca: b.identity.certificate, minVersion: 'TLSv1.3', servername: 'hypothesis-peer', checkServerIdentity: () => undefined })
  await new Promise<void>((resolve, reject) => { second.once('secureConnect', resolve); second.once('error', reject) })
  second.write(JSON.stringify({ kind: 'markdown', data: minimalPdf(['Ordinary synthetic research']).toString('base64') }) + '\n')
  const secondResponse = await new Promise<string>((resolve, reject) => { second.once('data', chunk => resolve(chunk.toString())); second.once('error', reject) })
  expect(JSON.parse(secondResponse)).toEqual({ ok: false })
  expect(b.peer.status().incoming).toHaveLength(0)
  second.destroy()
})

it('stop closes pre-handshake sockets and discards unapproved incoming notes', async () => {
  const { connect: connectRaw } = await import('node:net')
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const note = await saveNote(a.root, { title: 'Pending note', body: 'Unapproved synthetic material.' })
  await a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', note.id)
  expect(b.peer.status().incoming).toHaveLength(1)
  const raw = connectRaw(bb.address!.port, '127.0.0.1')
  raw.on('error', () => {})
  await new Promise<void>(resolve => raw.once('connect', resolve))
  const closed = new Promise<void>(resolve => raw.once('close', () => resolve()))
  b.peer.stop()
  await closed
  expect(b.peer.status()).toMatchObject({ active: false, incoming: [], certificate: null })
  expect(await listNotes(b.root)).toHaveLength(0)
})

it('honours cancellation before a reviewed note is written', async () => {
  const { root } = await setup()
  await expect(saveNote(root, { title: 'Cancelled', body: 'Synthetic note.' }, () => false)).rejects.toThrow()
  expect(await listNotes(root)).toHaveLength(0)
})

it('never transmits selected notes or papers that contain credentials', async () => {
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const note = await saveNote(a.root, { title: 'Test note', body: 'password = test-secret-12345' })
  await expect(a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', note.id)).rejects.toThrow()
  const text = 'A synthetic paper with enough ordinary research text to pass the gate. api_key = synthetic-secret-12345'
  const pdf = path.join(a.root, 'paper.pdf')
  await writeFile(pdf, minimalPdf([text]))
  const imported = await importPdf({ root: a.root, pdfPath: pdf, manifest: emptyManifest(), now: '2026-12-27', layout: async () => ({ tool: 'pymupdf', version: 'test', title: 'Study', regions: [{ kind: 'body', page: 1, text }] }) })
  await saveManifest(a.root, { version: 1, documents: { [imported.document!.id]: imported.document! } })
  await appendFile(imported.document!.markdownPath, '\napi_key = synthetic-secret-12345\n')
  await expect(a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'paper', imported.document!.id)).rejects.toThrow()
  expect(b.peer.status().incoming).toEqual([])
})

it('can undo a rejection briefly and stopping discards rejected items', async () => {
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const note = await saveNote(a.root, { title: 'Undo test', body: 'A synthetic research note.' })
  await a.peer.send('127.0.0.1', bb.address!.port, b.identity.certificate, 'note', note.id)
  const id = b.peer.status().incoming[0].id
  expect(b.peer.reject(id).undoUntil).toBeTruthy()
  expect(b.peer.status().incoming).toEqual([])
  b.peer.undoReject(id)
  expect(b.peer.status().incoming).toHaveLength(1)
  b.peer.reject(id)
  b.peer.stop()
  expect(() => b.peer.undoReject(id)).toThrow()
})

it('rejects credential-bearing notes from an authenticated peer before preview', async () => {
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const identity = (a.peer as unknown as { identity: { key: string; certificate: string } }).identity
  const socket = connect({ host: '127.0.0.1', port: bb.address!.port, key: identity.key, cert: identity.certificate, ca: b.identity.certificate, minVersion: 'TLSv1.3', servername: 'hypothesis-peer', checkServerIdentity: () => undefined })
  await new Promise<void>((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject) })
  const note = await saveNote(a.root, { title: 'Safe title', body: 'Ordinary research observation.' })
  const document = await prepareSharedMarkdown(a.root, 'note', note.id)
  const malicious = document.bytes.toString('utf8').replace('Ordinary research observation.', 'api_key = synthetic-secret-12345')
  socket.write(JSON.stringify({ kind: 'markdown', data: Buffer.from(malicious).toString('base64') }) + '\n')
  const response = await new Promise<string>((resolve, reject) => { socket.once('data', chunk => resolve(chunk.toString())); socket.once('error', reject) })
  expect(JSON.parse(response)).toEqual({ ok: false })
  expect(response).not.toContain('synthetic-secret')
  expect(b.peer.status().incoming).toEqual([])
  socket.destroy()
})

it('rejects clinical Markdown from an authenticated peer before preview', async () => {
  const a = await setup(), b = await setup()
  await a.peer.start('127.0.0.1', 0, [b.identity.certificate])
  const bb = await b.peer.start('127.0.0.1', 0, [a.identity.certificate])
  const note = await saveNote(a.root, { title: 'Research note', body: 'Ordinary research observation.' })
  const document = await prepareSharedMarkdown(a.root, 'note', note.id)
  const clinical = document.bytes.toString('utf8').replace('Ordinary research observation.', 'Clinic letter MRN ABC123')
  const identity = (a.peer as unknown as { identity: { key: string; certificate: string } }).identity
  const socket = connect({ host: '127.0.0.1', port: bb.address!.port, key: identity.key, cert: identity.certificate, ca: b.identity.certificate, minVersion: 'TLSv1.3', servername: 'hypothesis-peer', checkServerIdentity: () => undefined })
  await new Promise<void>((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject) })
  socket.write(JSON.stringify({ kind: 'markdown', data: Buffer.from(clinical).toString('base64') }) + '\n')
  const response = await new Promise<string>((resolve, reject) => { socket.once('data', chunk => resolve(chunk.toString())); socket.once('error', reject) })
  expect(JSON.parse(response)).toEqual({ ok: false })
  expect(b.peer.status().incoming).toEqual([])
  expect(await listNotes(b.root)).toHaveLength(0)
  socket.destroy()
})

it('generates ephemeral P-256 identities without exposing private keys', async () => {
  const { X509Certificate } = await import('node:crypto')
  const { peer, identity } = await setup()
  const cert = new X509Certificate(identity.certificate)
  expect(cert.publicKey.asymmetricKeyType).toBe('ec')
  expect(cert.publicKey.asymmetricKeyDetails?.namedCurve).toBe('prime256v1')
  expect(cert.keyUsage).toEqual(expect.arrayContaining(['1.3.6.1.5.5.7.3.1', '1.3.6.1.5.5.7.3.2']))
  expect(JSON.stringify(identity)).not.toContain('PRIVATE KEY')
  expect(JSON.stringify(peer.status())).not.toContain('PRIVATE KEY')
  peer.stop()
  expect(peer.status().certificate).toBeNull()
})
