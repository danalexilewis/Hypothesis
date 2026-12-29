// Explicit interoperability check: system Node sender, Electron's bundled Node receiver.
import { fork, type ChildProcess } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { prepareSharedMarkdown, screenSharedMarkdown } from '../../src/core/shared-markdown'
import { PrivatePeer } from '../../src/core/peer'
import { saveNote } from '../../src/core/notes'

const require = createRequire(import.meta.url)
const receiverMode = process.argv[2] === '--receiver'
if (receiverMode) {
  const receiver = new PrivatePeer(process.env.HYPOTHESIS_INTEROP_ROOT!)
  process.on('message', async (input: { id: number; action: string; certificate?: string; expectedHash?: string }) => {
    try {
      let value: unknown
      if (input.action === 'identity') value = await receiver.createIdentity()
      else if (input.action === 'start') value = await receiver.start('127.0.0.1', 0, [input.certificate!])
      else if (input.action === 'status') value = receiver.status().incoming
      else if (input.action === 'preview') {
        const incoming = receiver.status().incoming
        const preview = incoming.length === 1 ? await receiver.preview(incoming[0].id) : null
        value = Boolean(preview?.kind === 'note' && preview.title === 'Synthetic interoperability note' && createHash('sha256').update(preview.body).digest('hex') === input.expectedHash)
      } else if (input.action === 'stop') { receiver.stop(); value = true }
      else throw new Error('Unknown action')
      process.send?.({ id: input.id, ok: true, value })
    } catch { process.send?.({ id: input.id, ok: false }) }
  })
  process.on('disconnect', () => { receiver.stop(); process.exit(0) })
  process.send?.({ ready: true })
} else {
  const root = await mkdtemp(path.join(tmpdir(), 'hypothesis-peer-interop-'))
  const sender = new PrivatePeer(path.join(root, 'sender'))
  const wrong = new PrivatePeer(path.join(root, 'wrong'))
  let child: ChildProcess | undefined
  let sequence = 0
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>()
  let ready: () => void = () => undefined
  const readyPromise = new Promise<void>(resolve => { ready = resolve })
  const timeout = setTimeout(() => {
    for (const item of pending.values()) item.reject(new Error('Interop check timed out.'))
    pending.clear()
    child?.kill('SIGKILL')
  }, 25_000)
  timeout.unref()
  function request(action: string, certificate?: string, expectedHash?: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      pending.set(id, { resolve, reject })
      child!.send({ id, action, certificate, expectedHash }, error => { if (error) { pending.delete(id); reject(new Error('Receiver unavailable.')) } })
    })
  }
  try {
    child = fork(fileURLToPath(import.meta.url), ['--receiver'], {
      execPath: require('electron'), execArgv: ['--import', 'tsx'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HYPOTHESIS_INTEROP_ROOT: path.join(root, 'receiver') },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    child.on('message', (message: any) => {
      if (message?.ready) { ready(); return }
      const item = pending.get(message?.id)
      if (!item) return
      pending.delete(message.id)
      if (message.ok) item.resolve(message.value); else item.reject(new Error('Receiver action failed.'))
    })
    child.on('exit', () => { for (const item of pending.values()) item.reject(new Error('Receiver exited.')); pending.clear() })
    let startupTimer: ReturnType<typeof setTimeout> | undefined
    try { await Promise.race([readyPromise, new Promise<never>((_, reject) => { startupTimer = setTimeout(() => reject(new Error('Receiver did not start.')), 10_000) })]) }
    finally { clearTimeout(startupTimer) }
    const recipient = await request('identity') as { certificate: string }
    const senderIdentity = await sender.createIdentity()
    await wrong.createIdentity()
    const receiverStatus = await request('start', senderIdentity.certificate) as { address: { port: number } }
    await sender.start('127.0.0.1', 0, [recipient.certificate])
    await wrong.start('127.0.0.1', 0, [recipient.certificate])
    const note = await saveNote(path.join(root, 'sender'), { title: 'Synthetic interoperability note', body: 'Synthetic note for peer interoperability.\n' })
    const wrongNote = await saveNote(path.join(root, 'wrong'), { title: 'Synthetic wrong peer', body: 'Synthetic unrelated note.\n' })
    await assert.rejects(wrong.send('127.0.0.1', receiverStatus.address.port, recipient.certificate, 'note', wrongNote.id))
    assert.equal((await request('status') as unknown[]).length, 0)
    await sender.send('127.0.0.1', receiverStatus.address.port, recipient.certificate, 'note', note.id)
    assert.equal((await request('status') as unknown[]).length, 1)
    const sent = screenSharedMarkdown((await prepareSharedMarkdown(path.join(root, 'sender'), 'note', note.id)).bytes)
    assert.equal(await request('preview', undefined, createHash('sha256').update(sent.body).digest('hex')), true)
    await request('stop')
    console.log('PASS: Electron receiver accepts the pinned system Node peer and rejects a different certificate')
  } finally {
    clearTimeout(timeout)
    sender.stop(); wrong.stop()
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>(resolve => child!.once('exit', () => resolve()))
      child.disconnect()
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined
      try { await Promise.race([exited, new Promise<void>(resolve => { cleanupTimer = setTimeout(() => { child!.kill('SIGKILL'); resolve() }, 1000) })]) }
      finally { clearTimeout(cleanupTimer) }
    }
    await rm(root, { recursive: true, force: true })
  }
}
