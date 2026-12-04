'use client'

// A WhatsApp contact's status. WhatsApp shares no presence or last-seen, so this says only what their
// messages show: how recently they wrote, and whether a free-form reply is still allowed.

import { useEffect, useState } from 'react'
import { leftLabel, waStatus } from './window'

function useWaStatus(expiresAt: string | null | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [])
  return waStatus(expiresAt, now)
}

/** The avatar dot, only while they have just written. */
export function WaActiveDot({ expiresAt }: { expiresAt: string | null | undefined }) {
  const w = useWaStatus(expiresAt)
  if (!w.active) return null
  return <span title="Active now" aria-label="Active now" className="block w-2.5 h-2.5 rounded-full ring-2 ring-surface bg-green-500" />
}

/** "Active now" / "Last message 12m ago". */
export function WaActivity({ expiresAt }: { expiresAt: string | null | undefined }) {
  const w = useWaStatus(expiresAt)
  if (!w.activity) return null
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] ${w.active ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`}>
      {w.active && <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-green-500" />}
      {w.activity}
    </span>
  )
}

/** Free-form reply allowed (until when) or templates only. `short` for list rows. */
export function WaWindowChip({ expiresAt, short = false }: { expiresAt: string | null | undefined; short?: boolean }) {
  const w = useWaStatus(expiresAt)
  const title = w.open
    ? `${w.window} (${leftLabel(w.remainingMs)} left). You can write freely until then.`
    : "WhatsApp lets you write freely for 24 hours after the customer's last message; now only approved templates can be sent."
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${w.open ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'bg-surface-secondary text-foreground-muted'}`}
    >
      {short ? w.short : w.window}
    </span>
  )
}
