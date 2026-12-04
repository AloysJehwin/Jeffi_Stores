'use client'

import { useEffect, useState } from 'react'
import { isActive } from '@/lib/support/types'
import { ago } from './format'

/** Whether they are on the support page: "Online", else when they last were. `compact` = the avatar dot. */
export default function PresenceBadge({ lastSeenAt, compact = false }: { lastSeenAt: string | null | undefined; compact?: boolean }) {
  // Heartbeats age out between events, so re-render every few seconds.
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick(n => n + 1), 5000)
    return () => clearInterval(t)
  }, [])
  const on = isActive(lastSeenAt)
  const since = ago(lastSeenAt)
  const label = on ? 'Online' : lastSeenAt ? `Last seen ${since === 'now' ? 'just now' : `${since} ago`}` : 'Not seen yet'
  const dot = on ? 'bg-green-500' : 'bg-gray-400 dark:bg-gray-500'
  if (compact) return <span title={label} aria-label={label} className={`block w-2.5 h-2.5 rounded-full ring-2 ring-surface ${dot}`} />
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] ${on ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`}>
      <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  )
}
