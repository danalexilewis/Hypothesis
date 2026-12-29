/** Text and Markdown sources have no PDF page boundaries. */
export function isUnpagedSource(method: string | undefined): boolean {
  return method === 'local-text' || method === 'shared-text'
}

export const SHARED_SOURCE_LEAD = '> Received from a Hypothesis peer. Verify the original source before citing; attachments were not included.\n\n'

/** Remove only our wrapper, never whitespace belonging to the source itself. */
export function unpagedSourceText(body: string, method: string): string {
  const source = body.startsWith('\n') ? body.slice(1) : body
  if (method !== 'shared-text') return source
  return source.startsWith(SHARED_SOURCE_LEAD) ? source.slice(SHARED_SOURCE_LEAD.length) : source
}

export function studyPages(body: string, method = '') {
  if (isUnpagedSource(method)) return [{ number: 1, text: unpagedSourceText(body, method) }]
  return body.split(/\n(?=## Page \d+(?:\n|$))/).flatMap((section) => {
    const match = /^## Page (\d+)(?:\n|$)/.exec(section)
    return match ? [{ number: Number(match[1]), text: section.slice(match[0].length).trim() }] : []
  })
}
