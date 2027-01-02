// Text that PDFs and layout tools offer as a title but that names no particular work.
const SECTION = /^(?:authors?(?: affiliations?)?|affiliations?|abstract|summary|keywords?|introduction|background|contents|references|clinical quiz|quiz|editorial|correspondence|letter(?: to the editor)?|commentary|perspective|clinical science|open access|untitled|(?:original |review |research )?(?:article|paper|report|review|research)|case (?:report|series)|systematic review|meta-analysis)$/i
const MONTH = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\b/i

export function plausibleTitle(value: string | null | undefined): string | null {
  const title = value?.replace(/\s+/g, ' ').trim()
  if (!title || title.length < 8 || !title.includes(' ')) return null
  const junk =
    title.endsWith(':') ||
    SECTION.test(title) ||
    /\d+\s?\.\.\s?\d+/.test(title) || // a typesetter's page range
    /\.(?:pdf|docx?|indd|qxd|tex)\b/i.test(title) ||
    /^(?:microsoft word|doi\s*:|https?:)/i.test(title) ||
    // A journal issue, such as "Journal Name April 2025 48-2".
    (MONTH.test(title) && /\b(?:19|20)\d\d\b/.test(title) && /\b\d+\s?[-–(]\s?\d+\)?$/.test(title))
  return junk ? null : title
}
