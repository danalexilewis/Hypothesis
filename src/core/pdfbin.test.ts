import { describe, expect, it } from 'vitest'
import { titleFromPdfInfo } from './pdfbin'

describe('titleFromPdfInfo', () => {
  it('does not read the next field when Title is blank', () => {
    const text = 'Title:\nSubject:\nKeywords:\nPages: 15\n'
    expect(titleFromPdfInfo(text)).toBeNull()
  })

  it('keeps a real title', () => {
    expect(titleFromPdfInfo('Title:           Asymmetric Graves’ Orbitopathy\nSubject: thyroid\n')).toBe(
      'Asymmetric Graves’ Orbitopathy',
    )
  })
})
