'use client'
import { useState } from 'react'
import type { Citations, Work } from '@/src/core/citation-types'
import { referenceText } from '@/src/core/citations'

function EditReference({ work, onChange }: { work: Work; onChange: (value: Work) => void }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState(work.title)
  const [author, setAuthor] = useState(work.author ?? '')
  const [year, setYear] = useState(work.year ?? '')
  const [unavailable, setUnavailable] = useState(!!work.unavailable)
  const [error, setError] = useState('')
  const incomplete = !work.unavailable && (!work.author || !work.year)

  function apply() {
    if (!title.trim() || (year.trim() && !/^\d{4}$/.test(year.trim()))) {
      setError('Add a title and use a four digit year or leave it blank.')
      return
    }
    onChange({ ...work, title: title.trim(), author: author.trim() || undefined, year: year.trim() || undefined,
      unavailable: (!author.trim() || !year.trim()) && unavailable || undefined })
    setOpen(false)
    setError('')
  }

  return open ? (
    <div className="reference-edit" onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); apply() }
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false) }
    }}>
      <label>Title (required)<input maxLength={1000} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>Author (optional)<input maxLength={1000} value={author} onChange={event => setAuthor(event.target.value)} /></label>
      <label>Year (optional)<input inputMode="numeric" value={year} onChange={event => setYear(event.target.value)} /></label>
      {(!author.trim() || !year.trim()) && <label>
        <input type="checkbox" checked={unavailable} onChange={event => setUnavailable(event.target.checked)} /> Missing details are unavailable
      </label>}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button type="button" onClick={apply}>Update references</button>
        <button type="button" className="action" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  ) : (
    <button type="button" className="action reference-change" onClick={() => {
      setTitle(work.title)
      setAuthor(work.author ?? '')
      setYear(work.year ?? '')
      setUnavailable(!!work.unavailable)
      setError('')
      setOpen(true)
    }}>{incomplete ? 'Complete missing details' : 'Edit details'}</button>
  )
}

export function CitationList({ citations, onChange }: { citations: Citations; onChange?: (work: Work) => void }) {
  if (!citations.works.length) return null
  return (
    <section className="citation-list" aria-label="References">
      <h2>References</h2>
      <ol>
        {citations.works.map((work, i) => (
          <li key={work.sourceSha256}>
            <span>{citations.style === 'numbered' && <strong>[{i + 1}] </strong>}{referenceText(work)}</span>
            {work.url && <> <a href={work.url} target="_blank" rel="noreferrer">{work.url}</a></>}
            {onChange && <EditReference work={work} onChange={onChange} />}
          </li>
        ))}
      </ol>
    </section>
  )
}
