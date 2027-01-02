import { expect, it } from 'vitest'
import { referenceBack, referenceJump, resolveReferenceJump } from '../../components/reference-jump'

it('opens the precise repeated marker and rejects stale or shifted locations', () => {
  const text = '🌲 [3] and [3]'
  const pages = [{ number: 2, text }]
  const marker = { page: 2, start: text.lastIndexOf('['), exact: '[3]' }
  const link = new URL(referenceJump('abc/trees', 'digest', marker, '/graph#reference-3'), 'http://localhost')
  const token = link.searchParams.get('jump')!
  expect(resolveReferenceJump(pages, token)).toEqual(marker)
  expect(resolveReferenceJump(pages, token.replace(/^2-\d+/, '2-3'))).toBeUndefined()
  expect(resolveReferenceJump([{ number: 2, text: '🌲 [3] and [4]' }], token)).toBeUndefined()
  expect(resolveReferenceJump([...pages, ...pages], token)).toBeUndefined()
})

it('limits reader return destinations to the library and graph', () => {
  for (const back of [
    '/graph?work=a&filter=all&view=b&page=3#reference-a',
    '/?q=a%20b&scope=papers&offset=20#reference-b',
  ])
    expect(referenceBack(back)).toBe(back)
  for (const back of ['//example.com', '/\\example.com', '/notes', '/?next=external', ['/graph']])
    expect(referenceBack(back)).toBe('/')
})
