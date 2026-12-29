'use client'

// A WhatsApp contact's status. WhatsApp shares no presence or last-seen, so this says only what their
// messages show: how recently they wrote, and whether a free-form reply is still allowed.

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { leftLabel, waStatus } from './window'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

/** The window's state, ticking every 15 s on the store's clock. */
export function useWaStatus(expiresAt: string | null | undefined, t: T) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  const { timeZone, country } = useStoreConfig().region ?? {}
  return waStatus(expiresAt, now, t, timeZone, country)
}

/** The avatar dot, only while they have just written. */
export function WaActiveDot({ expiresAt }: { expiresAt: string | null | undefined }) {
  const t = useTranslations('admin.customers')
  const w = useWaStatus(expiresAt, t)
  if (!w.active) return null
  return <span title={t('support.wa.activeNow')} aria-label={t('support.wa.activeNow')} className="block w-2.5 h-2.5 rounded-full ring-2 ring-surface bg-green-500" />
}

/** "Active now" / "Last message 12m ago". */
export function WaActivity({ expiresAt }: { expiresAt: string | null | undefined }) {
  const t = useTranslations('admin.customers')
  const w = useWaStatus(expiresAt, t)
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
  const t = useTranslations('admin.customers')
  const w = useWaStatus(expiresAt, t)
  const title = w.open
    ? t('support.wa.openTitle', { window: w.window, left: leftLabel(w.remainingMs, t) })
    : t('support.wa.closedTitle')
  return (
    <span
      title={title}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${w.open ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400' : 'bg-surface-secondary text-foreground-muted'}`}
    >
      {short ? w.short : w.window}
    </span>
  )
}

/** The window chip with what it allows, in words: for the contact panel. */
export function WaWindowDetail({ expiresAt }: { expiresAt: string | null | undefined }) {
  const t = useTranslations('admin.customers')
  const w = useWaStatus(expiresAt, t)
  return (
    <div className="space-y-1.5">
      <WaWindowChip expiresAt={expiresAt} />
      {!w.open && <p className="text-xs text-foreground-muted">{t('support.wa.closedTitle')}</p>}
    </div>
  )
}
