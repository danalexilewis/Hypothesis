import { createReadStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { sha256 } from './paths'
import { unpagedSourceText } from './source-text'
import type { ManifestDocument } from './types'
// @ts-expect-error The desktop and server use the same CommonJS verifier.
import { readVerifiedSource } from './open-source.cjs'

export class ReadingError extends Error {}
export const mismatch = 'The local source has changed. Check the original before relying on this passage.'
export const missing = 'This library has no matching copy of the cited work.'

export function matchesSourceText(parsed: { data: Record<string, unknown>; body: string }, method: string, hash: string) {
  const expected = (parsed.data.conversion as { content_sha256?: string } | undefined)?.content_sha256
  const source = (parsed.data.source as { sha256?: string } | undefined)?.sha256
  if (source && source !== hash) return false
  const text = method === 'local-text' ? unpagedSourceText(parsed.body, method)
    : method.startsWith('shared-') ? parsed.body.slice(1) : parsed.body.trim()
  if (method === 'local-text' && (parsed.data.sourceFormat === 'markdown' || parsed.data.sourceFormat === 'text'))
    return sha256(text) === hash && (!expected || expected === hash)
  return !expected || sha256(text) === expected
}

// Only check retained originals when the user chooses a destination. Search
// reads the text projection and never opens a library full of original PDFs.
export async function checkOriginal(root: string, doc: ManifestDocument) {
  try {
    if (doc.method === 'local-text' && (doc.sourceFormat || doc.sourcePath)) {
      await readVerifiedSource(root, doc.id)
    } else if (doc.pdfPath) {
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(doc.pdfPath)) hash.update(chunk)
      if (hash.digest('hex') !== doc.sourceSha256) throw new ReadingError(mismatch)
    }
    // A peer copy has no retained original. Its own digest and conversion
    // are checked instead and its unverified label remains visible.
  } catch (error) {
    const absent = (error as NodeJS.ErrnoException)?.code === 'ENOENT'
    throw new ReadingError(absent ? missing : mismatch)
  }
}
