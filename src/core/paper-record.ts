import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { PaperDetails } from './paper-details'
import { sha256, studyDir, writeText } from './paths'

export interface PaperRecord extends PaperDetails {
  format: 'hypothesis-paper/1'
  name: string
  title: string
  source: { pdfSha256: string; bytes: number; pages: number }
  conversion: { method: string; poppler: string | null; layout?: string }
  /** Everything in the folder that may be shared. The PDF is never listed. */
  files: { path: string; bytes: number; sha256: string }[]
}

export async function readRecord(root: string, id: string): Promise<PaperRecord | null> {
  try { return JSON.parse(await readFile(path.join(studyDir(root, id), 'paper.json'), 'utf8')) as PaperRecord }
  catch { return null }
}

function readme(record: Omit<PaperRecord, 'files'>): string {
  const authors = record.authors.map(author => [author.given, author.family].filter(Boolean).join(' ') + (author.orcid ? ` (https://orcid.org/${author.orcid})` : ''))
  const line = (label: string, value: string | undefined) => value ? [`${label}: ${value}`] : []
  return [
    record.title,
    '',
    ...line('Authors', authors.join('; ') || 'Unknown'),
    ...line('Published', record.published ?? 'Unknown'),
    ...line('Journal', record.venue),
    ...line('DOI', record.doi && `https://doi.org/${record.doi}`),
    ...line('Licence', record.license),
    '',
    'Files',
    `${record.name}.md  Text taken from the PDF`,
    'figures/  Images taken from the PDF, if it has any',
    'paper.json  These details, with a SHA-256 hash of each file',
    '',
    'This folder is not signed. The hashes show whether a file changed, not who made it.',
    '',
  ].join('\n')
}

/** Write `README.txt` and `paper.json` for a study folder, from the files now in it. */
export async function writeRecord(root: string, id: string, input: Omit<PaperRecord, 'format' | 'name' | 'files'>): Promise<void> {
  const directory = studyDir(root, id)
  const name = path.basename(id)
  const { title, authors, published, doi, venue, license, source, conversion } = input
  const record = { format: 'hypothesis-paper/1' as const, name, title, authors, published, doi, venue, license, source, conversion }
  await writeText(path.join(directory, 'README.txt'), readme(record))
  const figures = await readdir(path.join(directory, 'figures')).catch(() => [])
  const paths = [`${name}.md`, 'README.txt', ...figures.filter(file => /^p\d+-\d+\.png$/.test(file)).sort().map(file => `figures/${file}`)]
  const files = await Promise.all(paths.map(async file => {
    const bytes = await readFile(path.join(directory, file))
    return { path: file, bytes: bytes.length, sha256: sha256(bytes) }
  }))
  await writeText(path.join(directory, 'paper.json'), `${JSON.stringify({ ...record, files }, null, 2)}\n`)
}
