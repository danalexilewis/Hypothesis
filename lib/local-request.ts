// Local UI actions only. These routes are not part of the agent's read contract.
export const noStore = { 'Cache-Control': 'no-store' }

export function localJson(request: Request) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  try {
    return !!origin && !!host && new URL(origin).host === host &&
      request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'application/json'
  } catch {
    return false
  }
}
