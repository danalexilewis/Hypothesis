import { expect, it } from 'vitest'
import { citationFields } from '../../components/citation-fields'

it('suggests a first author and separates a paper title from a following arXiv identifier', () => {
  const entry =
    '[101] John Yang, Carlos E Jimenez, and Ofir Press. 2024. SWE-agent: Agent-computer interfaces enable\nautomated software engineering. arXiv preprint arXiv:2405.15793 (2024).'
  expect(citationFields(entry)).toEqual({
    title: 'SWE-agent: Agent-computer interfaces enable automated software engineering',
    author: 'John Yang',
    year: '2024',
  })
})

it('keeps an unstructured citation out of the suggested online query', () => {
  expect(citationFields('[2] not enough structure')).toEqual({ title: '', author: '', year: '' })
  expect(citationFields('9. Vale, A. “Study of field timing.” Journal, 2023.')).toEqual({
    title: 'Study of field timing',
    author: 'Vale',
    year: '2023',
  })
  expect(citationFields('[7] Vale. https://example.org/path.')).toEqual({ title: '', author: 'Vale', year: '' })
})
