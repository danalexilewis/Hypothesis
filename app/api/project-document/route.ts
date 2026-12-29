export async function POST() {
  return Response.json({ message: 'Projects are retired and read-only. Create a note instead.' }, { status: 410 })
}
