'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

type Health = { state: 'healthy' | 'disabled' | 'error' | 'unavailable'; detail?: string }
type Desktop = { mcpStatus?: () => Promise<Health>; setMcp?: (enabled: boolean) => Promise<Health> }

export function McpIndicator() {
  const [health, setHealth] = useState<Health>({ state: 'unavailable' })
  const [busy, setBusy] = useState(false)
  const bridge = () => (window as unknown as { hypothesisDesktop?: Desktop }).hypothesisDesktop
  const refresh = useCallback(async () => {
    const status = bridge()?.mcpStatus
    if (status)
      setHealth(await status().catch((): Health => ({ state: 'error', detail: 'The agent service is unavailable.' })))
  }, [])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    return () => window.clearInterval(timer)
  }, [refresh])
  async function toggle() {
    const set = bridge()?.setMcp
    if (!set) return
    setBusy(true)
    try {
      setHealth(await set(health.state !== 'healthy'))
    } catch {
      setHealth({ state: 'error', detail: 'The agent service could not be updated.' })
    } finally {
      setBusy(false)
    }
  }
  const label = {
    healthy: 'Agents on',
    disabled: 'Agents off',
    error: 'Agents need attention',
    unavailable: 'Agents unavailable',
  }[health.state]
  return (
    <details className="mcp-indicator desk-only">
      <summary title="Agent connection status">
        <span aria-hidden="true" className={'mcp-dot ' + health.state} />
        {label}
      </summary>
      <div className="mcp-popover">
        <strong>Agent connection</strong>
        <p>
          {health.detail ||
            (health.state === 'healthy'
              ? 'A trusted agent can read your library and suggest abstracts for you to review.'
              : health.state === 'disabled'
                ? 'The local agent service is off.'
                : 'Open the desktop app to manage agent access.')}
        </p>
        {health.state !== 'unavailable' && (
          <button type="button" onClick={toggle} disabled={busy}>
            {busy ? 'Updating…' : health.state === 'healthy' ? 'Turn off' : 'Turn on'}
          </button>
        )}
        <Link
          href="/handbook/agents"
          onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
        >
          Connect an agent
        </Link>
      </div>
    </details>
  )
}
