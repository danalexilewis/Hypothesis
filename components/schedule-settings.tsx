'use client'
import { useState } from 'react'
import type { Schedule } from '@/src/core/watch'
import type { schedulerStatus } from '@/src/core/scheduler'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
type Status = Awaited<ReturnType<typeof schedulerStatus>>
export function ScheduleSettings({ initial, initialStatus }: { initial: Schedule; initialStatus: Status }) {
  const [schedule, setSchedule] = useState(initial)
  const [status, setStatus] = useState(initialStatus)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function save(action: 'enable' | 'disable' | 'schedule') {
    setBusy(true); setMessage('')
    try {
      const response = await fetch(`${base}/api/scheduler`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, schedule }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.message)
      setStatus(data)
      setMessage(action === 'schedule' ? 'Schedule saved.' : data.message)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update settings.') }
    finally { setBusy(false) }
  }
  return <>
    <form onSubmit={(event) => { event.preventDefault(); void save('schedule') }}>
      <div className="row"><label>Day <select value={schedule.weekday} onChange={(event) => setSchedule({ ...schedule, weekday: event.target.value as Schedule['weekday'] })}>{days.map((day) => <option value={day} key={day}>{day}</option>)}</select></label>
        <label>Time <input type="time" required value={schedule.time} onChange={(event) => setSchedule({ ...schedule, time: event.target.value })} /></label>
        <label>Timezone <input required value={schedule.timezone} onChange={(event) => setSchedule({ ...schedule, timezone: event.target.value })} /></label></div>
      <p><button disabled={busy}>Save schedule</button></p>
    </form>
    <h3>Background operation</h3><p>{status.message}</p>
    {status.available ? <p>The Mac checks the schedule about every five minutes while you are signed in, even when Hypothesis is closed. If a run is missed during sleep or shutdown, the latest missed run is made after wake or sign-in. It does not wake your Mac. Missed weeks are combined into one run.</p> : <p>You can still run your saved searches manually.</p>}
    {status.available ? <button type="button" disabled={busy} onClick={() => void save(status.enabled ? 'disable' : 'enable')}>{status.enabled ? 'Turn off background searching' : 'Turn on background searching'}</button> : null}
    {status.config?.lastAttempt ? <p>Last background attempt: {new Date(status.config.lastAttempt).toLocaleString('en-GB', { timeZone: 'UTC' })} UTC{status.config.lastError ? ` · ${status.config.lastError}` : ''}</p> : null}
    {message ? <p role="status">{message}</p> : null}
  </>
}
