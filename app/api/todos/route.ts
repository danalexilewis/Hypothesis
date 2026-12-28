import { changeTodo } from '@/src/core/todos'
import { hypothesisRoot } from '@/src/core/paths'

export async function POST(request: Request) {
  try {
    return Response.json(await changeTodo(hypothesisRoot(), await request.json()))
  } catch {
    return Response.json({ message: 'Could not save this to-do. Check the task and try again.' }, { status: 400 })
  }
}
