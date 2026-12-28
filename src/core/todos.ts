import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import { contentDir, writeText } from './paths'

const idSchema = z.uuid()
export const taskChange = z.union([
  z.object({
    body: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[^\r\n]+$/),
  }),
  z.object({ id: idSchema, done: z.boolean() }),
])
export type Todo = { id: string; body: string; done: boolean }
const directory = (root: string) => path.join(contentDir(root), 'todos')
function parse(id: string, raw: string) {
  const match = /^- \[([ xX])\] ([^\r\n]+)\r?\n?$/.exec(raw)
  if (!match) throw new Error('Expected one Markdown task per file.')
  return { id, done: match[1] !== ' ', body: match[2] }
}

export async function listTodos(root: string) {
  const dir = directory(root)
  const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const tasks: Todo[] = []
  for (const name of names.sort()) {
    const id = name.slice(0, -3)
    if (!name.endsWith('.md') || !idSchema.safeParse(id).success) continue
    tasks.push(parse(id, await readFile(path.join(dir, name), 'utf8')))
  }
  return tasks
}

export async function changeTodo(root: string, input: unknown) {
  const change = taskChange.parse(input)
  const dir = directory(root)
  await mkdir(dir, { recursive: true })
  if ('body' in change) {
    const id = randomUUID()
    await writeFile(path.join(dir, id + '.md'), '- [ ] ' + change.body + '\n', { flag: 'wx' })
    return { id }
  }
  const file = path.join(dir, change.id + '.md')
  const task = parse(change.id, await readFile(file, 'utf8'))
  await writeText(file, '- [' + (change.done ? 'x' : ' ') + '] ' + task.body + '\n')
  return { id: change.id }
}
