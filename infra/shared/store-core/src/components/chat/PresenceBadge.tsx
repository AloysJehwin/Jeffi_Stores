'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { isActive } from '@/lib/support/types'
import { ago } from './format'

/** Whether they are on the support page: "Online", else when they last were. `compact` = the avatar dot. */
export default function PresenceBadge({ lastSeenAt, compact = false }: { lastSeenAt: string | null | undefined; compact?: boolean }) {
  const t = useTranslations('ui.chat.presence')
  // Heartbeats age out between events, so re-render every few seconds.
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 5000)
    return () => clearInterval(timer)
  }, [])
  const on = isActive(lastSeenAt)
  // ago() gives "10m", "2h", "3d" or "now".
  const [, count, unit] = /^(\d+)([mhd])$/.exec(ago(lastSeenAt)) ?? []
  // i18n-keys: ui.chat.presence.seen.*
  const label = on ? t('online') : !lastSeenAt ? t('notSeen') : unit ? t(`seen.${unit}`, { count: Number(count) }) : t('justNow')
  const dot = on ? 'bg-green-500' : 'bg-gray-400 dark:bg-gray-500'
  if (compact) return <span title={label} aria-label={label} className={`block w-2.5 h-2.5 rounded-full ring-2 ring-surface ${dot}`} />
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[11px] ${on ? 'text-green-600 dark:text-green-400' : 'text-foreground-muted'}`}>
      <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  )
}
