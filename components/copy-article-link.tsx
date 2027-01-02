'use client'

import { useState } from 'react'

export function CopyArticleLink({ href }: { href: string }) {
  const [status, setStatus] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(href)
      setStatus('Copied')
    } catch {
      setStatus('manual')
    }
  }
  return (
    <span>
      <button type="button" className="action" onClick={copy} title="Copy a Hypothesis link without sharing the file">
        {status === 'Copied' ? 'Link copied' : 'Copy article link'}
      </button>
      {status === 'manual' && (
        <input aria-label="Article link" readOnly value={href} onFocus={(event) => event.target.select()} />
      )}
    </span>
  )
}
