import { describe, expect, it } from 'vitest'
import { assemblePages, parseBbox, type Word } from './bbox'

function word(text: string, xMin: number, yMin: number, xMax: number, yMax: number): Word {
  return { text, xMin, yMin, xMax, yMax }
}

describe('assemblePages', () => {
  it('reads the left column before the right column', () => {
    const pages = assemblePages([
      {
        width: 600,
        height: 800,
        words: [
          word('Title', 72, 40, 110, 60),
          word('spans', 116, 40, 170, 60),
          word('the', 176, 40, 210, 60),
          word('page', 216, 40, 270, 60),
          word('width', 276, 40, 330, 60),
          word('here', 336, 40, 390, 60),
          word('fully', 396, 40, 450, 60),
          word('across', 456, 40, 520, 60),
          word('Left', 72, 100, 110, 112),
          word('one', 116, 100, 150, 112),
          word('Right', 340, 100, 390, 112),
          word('one', 396, 100, 430, 112),
          word('Left', 72, 120, 110, 132),
          word('two', 116, 120, 150, 132),
          word('Right', 340, 120, 390, 132),
          word('two', 396, 120, 430, 132),
        ],
      },
    ])
    expect(pages[0].text.startsWith('Title spans')).toBe(true)
    const left = pages[0].text.indexOf('Left one')
    const right = pages[0].text.indexOf('Right one')
    expect(left).toBeGreaterThan(-1)
    expect(right).toBeGreaterThan(left)
    expect(pages[0].text.indexOf('Left two')).toBeLessThan(pages[0].text.indexOf('Right one'))
  })

  it('does not join a hyphen onto a new sentence', () => {
    const pages = assemblePages([
      {
        width: 600,
        height: 800,
        words: [
          word('well-', 72, 100, 120, 112),
          word('Known', 72, 116, 130, 128),
        ],
      },
    ])
    expect(pages[0].text).toBe('well- Known')
  })

  it('rejoins a hyphen that only exists because the line broke', () => {
    const pages = assemblePages([
      {
        width: 600,
        height: 800,
        words: [
          word('graves-or-', 72, 100, 160, 112),
          word('bitopathy', 72, 116, 140, 128),
        ],
      },
    ])
    expect(pages[0].text).toBe('graves-orbitopathy')
  })

  it('parses poppler bbox and keeps the words', () => {
    const xhtml = `<?xml version="1.0"?><html><body><doc>
      <page width="612.000000" height="792.000000">
        <flow><block><line>
          <word xMin="72.000000" yMin="80.000000" xMax="120.000000" yMax="92.000000">T3 &lt; T4</word>
        </line></block></flow>
      </page>
    </doc></body></html>`
    const pages = assemblePages(parseBbox(xhtml))
    expect(pages).toHaveLength(1)
    expect(pages[0].text).toBe('T3 < T4')
  })
})
