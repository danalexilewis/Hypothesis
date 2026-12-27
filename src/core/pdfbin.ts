import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { LayoutDocument } from './layout'

const run = promisify(execFile)
function exec(command: string, args: string[], options: { timeout: number; maxBuffer?: number; env?: NodeJS.ProcessEnv }) {
  return run(command, args, { ...options, windowsHide: true })
}

export interface PdfInfo {
  title: string | null
  pages: number
  encrypted: boolean
}

export async function commandVersion(command: string): Promise<string | null> {
  try {
    const result = await exec(command, ['-v'], { timeout: 10_000 })
    const text = `${result.stdout}\n${result.stderr}`
    const match = /([\d]+\.[\d.]+)/.exec(text)
    return match ? match[1] : 'present'
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? ''
    const match = /([\d]+\.[\d.]+)/.exec(stderr)
    if (match) return match[1]
    return null
  }
}

export function titleFromPdfInfo(text: string): string | null {
  const titleLine = /^Title:[ \t]*(.*)$/m.exec(text)?.[1]?.trim() ?? ''
  if (!titleLine || titleLine.toLowerCase() === 'untitled') return null
  const label = titleLine.replace(/:$/, '').trim().toLowerCase()
  const fieldLabels = ['subject', 'keywords', 'author', 'creator', 'producer', 'creationdate', 'moddate', 'pages', 'encrypted']
  if (fieldLabels.includes(label)) return null
  return titleLine
}

export async function readPdfInfo(file: string): Promise<PdfInfo> {
  const result = await exec('pdfinfo', [file], { timeout: 20_000 })
  const text = result.stdout
  const pages = Number(/^Pages:[ \t]+(\d+)/m.exec(text)?.[1] ?? '0')
  const encrypted = /^Encrypted:[ \t]+yes/m.test(text)
  return { title: titleFromPdfInfo(text), pages, encrypted }
}

export async function extractBbox(file: string): Promise<string> {
  const result = await exec('pdftotext', ['-bbox-layout', '-enc', 'UTF-8', file, '-'], {
    timeout: 60_000,
    maxBuffer: 32 * 1024 * 1024,
  })
  return result.stdout
}

/** The layout engine ingest shells out to. Docling ships if it passes every row PyMuPDF passes. */
export const LAYOUT_TOOL = 'pymupdf'

export function layoutMethod(tool: string): string {
  if (tool === 'docling') return 'docling-standard'
  if (tool === 'pymupdf') return 'pymupdf-layout'
  return `${tool}-layout`
}

export function layoutPython(root: string): string {
  return process.env.HYPOTHESIS_LAYOUT_PYTHON ?? path.join(root, 'tools', '.venv', 'bin', 'python')
}

export function layoutScript(root: string, tool: string = LAYOUT_TOOL): string {
  const name = tool === 'docling' ? 'layout_docling.py' : 'layout_pymupdf.py'
  return path.join(process.env.HYPOTHESIS_LAYOUT_DIR ?? path.join(root, 'tools'), name)
}

export async function runLayout(root: string, pdf: string, figureDir: string): Promise<LayoutDocument> {
  const python = layoutPython(root)
  const script = layoutScript(root)
  try {
    await access(python)
    await access(script)
  } catch {
    throw new Error('The layout tool is not installed. Nothing was written.')
  }
  const env: NodeJS.ProcessEnv = { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' }
  delete env.XAI_API_KEY
  const result = await exec(python, [script, pdf, '--figures', figureDir], {
    timeout: 600_000,
    maxBuffer: 64 * 1024 * 1024,
    env,
  })
  return JSON.parse(result.stdout) as LayoutDocument
}

export async function which(command: string): Promise<string | null> {
  try {
    const result = await exec(process.platform === 'win32' ? 'where.exe' : 'which', [command], { timeout: 5_000 })
    return result.stdout.trim() || null
  } catch {
    return null
  }
}
