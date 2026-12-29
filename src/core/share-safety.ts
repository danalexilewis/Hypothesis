import { clinicalFindings } from './gate'

/** A conservative local screening check, applied before selected content is transmitted. */
export function hasSensitiveContent(text: string): boolean {
  let decoded = text
  try { decoded = decodeURIComponent(text) } catch { /* Literal percent signs are common. */ }
  const patterns = /-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passkey|bearer|authorization|token|secret)\b\s*[:=]\s*["']?\S{4,}|\bBearer\s+[A-Za-z0-9._~+\/-]{12,}|\bAKIA[0-9A-Z]{16}\b|\b(?:https?|ftp):\/\/[^\s/@]+:[^\s/@]+@|\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,})/i
  return [text, decoded].some(value => clinicalFindings(value).length > 0 || patterns.test(value))
}
