'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Icon } from './icon'

export function OpenSource({ id }: { id: string }) {
  const [message, setMessage] = useState('')
  return <>
    <Link href={'/source-files/' + encodeURIComponent(id)} prefetch={false} title="Opens a verified copy; edits will not update the library" onClick={event => {
      const open = window.hypothesisDesktop?.openSource
      if (!open) return
      event.preventDefault()
      setMessage('Opening verified copy…')
      void open(id).then(result => setMessage(result.ok ? 'Opened a verified copy. Edits will not update your library.' : result.message || 'Could not open the original.')).catch(() => setMessage('Could not open the original.'))
    }}>Open verified copy <Icon name="external" /></Link>
    {message && <span role="status">{message}</span>}
  </>
}
