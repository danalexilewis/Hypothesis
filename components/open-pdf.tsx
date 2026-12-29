'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon } from './icon'

export function OpenPdf({ id }: { id: string }) {
  const [message, setMessage] = useState('')
  return <>
    <Link href={'/pdfs/' + id} target="_blank" rel="noopener noreferrer" onClick={event => {
      const open = window.hypothesisDesktop?.openPdf
      if (!open) return
      event.preventDefault()
      setMessage('Opening PDF…')
      void open(id).then(result => setMessage(result.ok ? 'Opened in your PDF app.' : result.message || 'Could not open this PDF.')).catch(() => setMessage('Could not open this PDF.'))
    }}>Open PDF <Icon name="external" /></Link>
    {message && <span role="status">{message}</span>}
  </>
}
