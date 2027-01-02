import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const { repositoryHosts, repositoryUrl } = createRequire(import.meta.url)('../tools/desktop/research/repositories.cjs')

describe('selected university PDF locations', () => {
  it.each([
    'https://eprints.whiterose.ac.uk/id/eprint/12345/1/article.pdf',
    'https://discovery.ucl.ac.uk/id/eprint/1471263/1/06963470.pdf',
    'https://kar.kent.ac.uk/55751/1/p8-seijas.pdf',
    'https://centaur.reading.ac.uk/105313/1/SB_RSE_paper.pdf',
  ])('allows a public deposit and its provenance host %s', href => {
    const url = new URL(href)
    expect(repositoryUrl(url)).toBe(href)
    expect(repositoryHosts).toContain(url.hostname)
  })

  it('resolves legacy White Rose metadata to the current path before any download', () => {
    const legacy = new URL('https://eprints.whiterose.ac.uk/12345/2/Accepted%20copy%20(2).PDF')
    const href = repositoryUrl(legacy)
    expect(href).toBe('https://eprints.whiterose.ac.uk/id/eprint/12345/2/Accepted%20copy%20(2).PDF')
    expect(repositoryUrl(new URL(href))).toBe(href)
  })

  it.each([
    'http://kar.kent.ac.uk/42/1/file.pdf',
    'https://kar.kent.ac.uk.example.org/42/1/file.pdf',
    'https://user@kar.kent.ac.uk/42/1/file.pdf',
    'https://kar.kent.ac.uk:8080/42/1/file.pdf',
    'https://kar.kent.ac.uk/42/1/file.pdf?token=secret',
    'https://kar.kent.ac.uk/42/1/file.pdf#fragment',
    'https://kar.kent.ac.uk/id/eprint/42/1/file.pdf',
    'https://discovery.ucl.ac.uk/42/1/file.pdf',
    'https://centaur.reading.ac.uk/cgi/42/1/file.pdf',
    'https://eprints.whiterose.ac.uk/id/eprint/42/',
  ])('rejects unsupported origins and routes %s', href => {
    expect(repositoryUrl(new URL(href))).toBeUndefined()
  })

  it.each([
    'x/1/file.pdf', '42/a/file.pdf', '42/1/.pdf', '42/1/file.pdf.html',
    '42/1/other/file.pdf', '42/1/f%2File.pdf', '42/1/f%5cile.pdf',
    '42/1/f%252file.pdf', '42/1/f%00ile.pdf', '42/1/f%zzile.pdf',
  ])('rejects malformed deposit paths across repositories %s', path => {
    for (const host of repositoryHosts) {
      const prefix = host === 'discovery.ucl.ac.uk' ? 'id/eprint/' : ''
      expect(repositoryUrl(new URL(`https://${host}/${prefix}${path}`))).toBeUndefined()
    }
  })
})
