import { describe, expect, it } from 'vitest'
import { classifyExtract, clinicalFindings } from './gate'

describe('clinical gate', () => {
  it('allows a study that talks about patients', () => {
    const text = 'We enrolled 40 patients with Graves orbitopathy. doi:10.1210/jc.2016-2573'
    expect(clinicalFindings(text)).toEqual([])
    expect(classifyExtract(text, 1, [])).toBe('study')
  })

  it('refuses a clinic letter and does not call it a study', () => {
    const text = 'Clinic letter\nPatient: Ann Example\nNHS number: 485 777 3456\nDate of birth: 1 January 1980'
    const findings = clinicalFindings(text)
    expect(findings.map((finding) => finding.rule)).toContain('nhs-number')
    expect(findings.map((finding) => finding.rule)).toContain('clinic-letter')
    expect(classifyExtract(text, 1, findings)).toBe('refused')
  })

  it('holds an empty text layer as a scan', () => {
    expect(classifyExtract('', 4, [])).toBe('scan')
  })
})
