import { changeDiscovery, readDiscoveries } from '@/src/core/discoveries'
import { hypothesisRoot } from '@/src/core/paths'

export async function GET() {
  try { return Response.json(await readDiscoveries(hypothesisRoot())) }
  catch { return Response.json({ message: 'Could not load findings.' }, { status: 500 }) }
}

export async function POST(request: Request) {
  try {
    await changeDiscovery(hypothesisRoot(), await request.json())
    return Response.json(await readDiscoveries(hypothesisRoot()))
  } catch { return Response.json({ message: 'Could not save this review. Please try again.' }, { status: 400 }) }
}
