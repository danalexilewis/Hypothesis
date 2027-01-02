import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseBbox } from './bbox'
import { proposedTitle } from './layout'
import { ownDois, lookupPaper } from './paper-details'
import { runLayout, titleFromPdfInfo } from './pdfbin'
import { runWithInput } from './preview'

export interface ProposedDetails {
  title: string | null
  author: string | null
  published: string | null
  doi: string | null
}

/** What an import would record, worked out before approval. Call only with screened bytes. */
export async function proposeDetails(root: string, bytes: Buffer, knownDoi?: string): Promise<ProposedDetails> {
  const directory = await mkdtemp(path.join(tmpdir(), 'hypothesis-details-'))
  try {
    const snapshot = path.join(directory, 'source.pdf')
    await writeFile(snapshot, bytes, { mode: 0o600, flag: 'wx' })
    await mkdir(path.join(directory, 'figures'), { mode: 0o700 })
    const [info, xhtml] = await Promise.all([
      runWithInput('pdfinfo', ['-'], bytes),
      runWithInput('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', '-f', '1', '-l', '2', '-', '-'], bytes),
    ])
    const firstPages = parseBbox(xhtml).map(page => page.words.map(word => word.text).join(' ')).join('\n')
    const [layout, found] = await Promise.all([
      runLayout(root, snapshot, path.join(directory, 'figures')).catch(() => null),
      lookupPaper(knownDoi ? [knownDoi] : ownDois(info, firstPages), firstPages),
    ])
    return {
      title: found?.title ?? (layout ? proposedTitle({ layout, pdfTitle: titleFromPdfInfo(info) }) : null),
      author: found?.authors[0]?.family ?? null,
      published: found?.published ?? null,
      doi: found?.doi ?? null,
    }
  } catch {
    return { title: null, author: null, published: null, doi: null }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
