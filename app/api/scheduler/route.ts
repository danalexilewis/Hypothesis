import { hypothesisRoot } from '@/src/core/paths'
import { schedulerEnvironment, schedulerStatus, setScheduler, updateSchedule } from '@/src/core/scheduler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function GET() {
  try { return Response.json(await schedulerStatus(schedulerEnvironment(hypothesisRoot()))) }
  catch { return Response.json({ message: 'Could not read background search status.' }, { status: 500 }) }
}
export async function POST(request: Request) {
  try {
    const body = await request.json()
    const root = hypothesisRoot()
    if (body.action === 'enable' || body.action === 'disable') return Response.json(await setScheduler(schedulerEnvironment(root), body.action === 'enable'))
    if (body.action === 'schedule') {
      await updateSchedule(root, body.schedule)
      return Response.json(await schedulerStatus(schedulerEnvironment(root)))
    }
    return Response.json({ message: 'Unknown action.' }, { status: 400 })
  } catch (error) {
    return Response.json({ message: error instanceof Error ? error.message : 'Could not update background searches.' }, { status: 400 })
  }
}
