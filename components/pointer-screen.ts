// Finds things on the page by the words a person would use, and tells an agent
// what is there. Neither function reads what someone has typed.
export const pointerLayer = 'agent-pointer'

const controls = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="option"], [contenteditable="true"]'
// Private annotations, unapproved documents and peers' papers.
const withheld = `[data-private], [inert], .${pointerLayer}`
const regions = 'section, nav, aside, dialog, form, [role="group"], [role="dialog"]'

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()
const fold = (text: string) => tidy(text).toLowerCase().replace(/[“”]/g, '"').replace(/[‘’]/g, "'")

function words(element: Element): string {
  let text = ''
  for (const node of element.childNodes) {
    if (node instanceof Text) text += node.data
    else if (node instanceof Element && !node.matches('small, kbd, input, select, textarea, svg, [aria-hidden="true"]'))
      text += words(node) + ' '
  }
  return text
}

function labelled(element: Element) {
  const ids = element.getAttribute('aria-labelledby')?.split(/\s+/) ?? []
  return tidy(element.getAttribute('aria-label') ?? ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' '))
}

export function nameOf(element: Element): string {
  const own = labelled(element)
  if (own) return own
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    const label = element.labels?.[0]
    return tidy((label && words(label)) || element.getAttribute('placeholder') || '')
  }
  // The text of an editor is the person's own writing.
  if (element.matches('[contenteditable]')) return 'Text editor'
  return tidy(words(element)) || tidy(element.textContent ?? '') || tidy(element.getAttribute('title') ?? '')
}

function kindOf(element: Element) {
  if (element.matches('a')) return 'link'
  if (element.matches('select')) return 'choice'
  if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type)) return element.type
  return isTyped(element) ? 'field' : 'button'
}

export function isTyped(element: Element) {
  return element.matches('textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="file"], [type="range"])')
}

/** The modal window in front, or the whole page. */
export function front(): Element {
  return [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body
}

const regionOf = (element: Element) => {
  for (let at = element.parentElement?.closest(regions); at; at = at.parentElement?.closest(regions)) {
    const name = labelled(at)
    if (name) return name
  }
  return ''
}

function visible(): HTMLElement[] {
  return [...front().querySelectorAll<HTMLElement>(controls)].filter(
    (element) => !element.closest(withheld) && element.checkVisibility({ visibilityProperty: true }) && element.getClientRects().length > 0,
  )
}

export function find(name: string, within?: string): HTMLElement | null {
  const wanted = fold(name)
  const named = visible()
    .filter((element) => !within || fold(regionOf(element)) === fold(within))
    .map((element) => ({ element, name: fold(nameOf(element)) }))
  const hit =
    named.find((item) => item.name === wanted) ??
    named.find((item) => item.name.startsWith(wanted)) ??
    named.find((item) => wanted.length > 2 && item.name.includes(wanted))
  return hit?.element ?? null
}

export function describe(path: string) {
  const root = front()
  const all = visible()
  const heading = document.querySelector('main h1')
  return {
    path,
    heading: heading && !heading.closest(withheld) ? tidy(heading.textContent ?? '') : '',
    ...(root === document.body ? {} : { window: labelled(root) || 'Dialog' }),
    controls: all.slice(0, 150).flatMap((element) => {
      const name = nameOf(element).slice(0, 160)
      if (!name) return []
      const within = regionOf(element)
      return {
        name,
        kind: kindOf(element),
        ...(within && { within }),
        ...(element.matches(':disabled') && { disabled: true }),
        ...(element.matches('[aria-current]:not([aria-current="false"]), [aria-pressed="true"]') && { current: true }),
      }
    }),
    ...(all.length > 150 && { more: all.length - 150 }),
  }
}
