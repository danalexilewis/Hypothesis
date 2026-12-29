import { mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import lockfile from 'proper-lockfile'
import { libraryDir } from './paths'

export class LibraryBusyError extends Error {
  constructor() {
    super('The library is busy. Wait for the other operation to finish and try again; a lock left by a crashed process expires after one hour.')
    this.name = 'LibraryBusyError'
  }
}

/**
 * Serialize mutations across cooperating app and CLI processes. This lock is
 * not reentrant. It requires a filesystem with atomic mkdir and reliable mtimes.
 * A crashed owner's lock is reclaimed after an hour; suspending a live holder
 * for that long can cause compromise. proper-lockfile's default compromise
 * handler terminates the process rather than allowing it to keep writing.
 */
export async function withLibraryMutation<T>(root: string, work: () => Promise<T>): Promise<T> {
  const directory = libraryDir(root)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const canonical = await realpath(directory)
  const release = await lockfile.lock(canonical, {
    lockfilePath: path.join(canonical, '.mutation.lock'),
    stale: 60 * 60_000,
    update: 10_000,
    retries: { retries: 250, factor: 1, minTimeout: 100, maxTimeout: 100 },
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ELOCKED') throw new LibraryBusyError()
    throw error
  })
  try { return await work() } finally { await release() }
}
