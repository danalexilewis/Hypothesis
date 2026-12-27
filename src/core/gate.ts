export const RECOGNIZER_VERSION = 'hypothesis-clinical-1'

export interface Toolchain {
  pdftotext: string | null
  pdfinfo: string | null
  qmd: string | null
  recognizers: string
}

export interface ClinicalFinding {
  rule: string
  detail: string
}

const NHS_NUMBER = /\bNHS\s*number\b[^0-9]{0,12}(\d{3}\s?\d{3}\s?\d{4})\b/i
const HOSPITAL_NUMBER = /\bhospital\s+number\b[^A-Z0-9]{0,12}[A-Z0-9][A-Z0-9-]{2,}/i
const MEDICAL_RECORD = /\b(medical\s+record\s+number|\bMRN\b)\b[^A-Z0-9]{0,12}[A-Z0-9][A-Z0-9-]{2,}/i
const SSN = /\b\d{3}-\d{2}-\d{4}\b/
const CLINIC_LETTER = /\bclinic\s+letter\b/i

export function clinicalFindings(text: string): ClinicalFinding[] {
  const findings: ClinicalFinding[] = []
  if (NHS_NUMBER.test(text)) findings.push({ rule: 'nhs-number', detail: 'NHS number' })
  if (HOSPITAL_NUMBER.test(text)) findings.push({ rule: 'hospital-number', detail: 'hospital number' })
  if (MEDICAL_RECORD.test(text)) findings.push({ rule: 'medical-record', detail: 'medical record number' })
  if (SSN.test(text)) findings.push({ rule: 'ssn', detail: 'social security number' })
  if (CLINIC_LETTER.test(text)) findings.push({ rule: 'clinic-letter', detail: 'clinic letter' })
  const lines = text.split(/\n/)
  for (let index = 0; index < lines.length; index += 1) {
    if (!/date of birth/i.test(lines[index])) continue
    const window = lines.slice(Math.max(0, index - 3), index + 4).join('\n')
    if (/\bpatient\b/i.test(window) || NHS_NUMBER.test(window) || HOSPITAL_NUMBER.test(window)) {
      findings.push({ rule: 'date-of-birth', detail: 'date of birth next to a patient identifier' })
      break
    }
  }
  return findings
}

export type FileClass = 'study' | 'scan' | 'refused'

export function classifyExtract(text: string, pages: number, findings: ClinicalFinding[]): FileClass {
  if (findings.length > 0) return 'refused'
  const alnum = text.replace(/[^A-Za-z0-9]/g, '').length
  const thin = pages === 0 || (alnum < 40 * Math.max(pages, 1) && alnum < 200)
  if (thin) return 'scan'
  return 'study'
}
