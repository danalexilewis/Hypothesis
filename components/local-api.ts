const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''

export async function post<T>(route: string, data: object): Promise<T> {
  const response = await fetch(base + '/api/' + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.message || 'Check your selection and try again.')
  return payload
}
