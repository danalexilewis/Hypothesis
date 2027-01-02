import { describe, expect, it } from 'vitest'
import { plausibleTitle } from './title'

describe('plausibleTitle', () => {
  it('rejects headings, typesetting names and journal issues offered as titles', () => {
    for (const junk of ['Authors:', 'Clinical Quiz', 'Australian Prescriber April 2025 48-2', 'bvaf149-3 1137..1137', 'Microsoft Word - final.docx', 'Review Article', '']) {
      expect(plausibleTitle(junk), junk).toBeNull()
    }
  })

  it('keeps real titles', () => {
    for (const title of ['Adrenal insufficiency in giant cell arteritis', 'Gestational Pituitary Apoplexy', 'Thyroid function in 2024: May we stop screening?']) {
      expect(plausibleTitle(title)).toBe(title)
    }
  })
})
