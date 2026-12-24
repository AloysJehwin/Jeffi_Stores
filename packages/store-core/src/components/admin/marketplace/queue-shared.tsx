'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { Badge, type Tone } from '@/components/admin/kit/core'
import { CHANNEL_LABEL, type Logistics, type OrderChannel } from '@/lib/marketplace/types'

// Shared bits of the marketplace Orders / Returns / Overview tabs (client-safe: no server imports).

export type Channel = 'myntra' | 'ajio' | 'flipkart'
/** The queue also runs across channels and for Amazon (the order pipeline's wider channel set). */
export type QueueChannel = OrderChannel | 'all'
export const CHANNEL_NAME: Record<OrderChannel, string> = CHANNEL_LABEL

export const LOGISTICS_LABEL: Record<Logistics, string> = { marketplace: 'Marketplace courier', self: 'Self-ship', fba: 'Fulfilled by Amazon' }

export const MARKET_STATUS: Record<string, { label: string; tone: Tone }> = {
  created: { label: 'New', tone: 'amber' },
  accepted: { label: 'Accepted', tone: 'blue' },
  packed: { label: 'Packed', tone: 'blue' },
  ready_to_dispatch: { label: 'Ready to dispatch', tone: 'blue' },
  shipped: { label: 'Shipped', tone: 'green' },
  delivered: { label: 'Delivered', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  rejected: { label: 'Rejected', tone: 'red' },
  returned: { label: 'Returned', tone: 'amber' },
}

export const RETURN_STATUS: Record<string, { label: string; tone: Tone }> = {
  initiated: { label: 'Initiated', tone: 'amber' },
  in_transit: { label: 'In transit', tone: 'blue' },
  received: { label: 'Received', tone: 'blue' },
  qc_passed: { label: 'QC passed', tone: 'green' },
  qc_failed: { label: 'QC failed', tone: 'red' },
  closed: { label: 'Closed', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
}

export function StatusPill({ status, map = MARKET_STATUS }: { status: string; map?: Record<string, { label: string; tone: Tone }> }) {
  const t = useTranslations('admin.marketing')
  const s = map[status]
  // i18n-keys: admin.marketing.marketplace.marketStatus.*
  // i18n-keys: admin.marketing.marketplace.returnStatus.*
  const key = map === RETURN_STATUS ? `marketplace.returnStatus.${status}` : map === MARKET_STATUS ? `marketplace.marketStatus.${status}` : ''
  const label = s ? (key && t.has(key) ? t(key) : s.label) : status.replace(/_/g, ' ')
  return <Badge tone={s?.tone ?? 'muted'}>{label}</Badge>
}

/** Re-renders every `ms` so countdowns stay current. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

type T = ReturnType<typeof useTranslations>

function span(t: T, ms: number): string {
  const mins = Math.max(1, Math.round(Math.abs(ms) / 60_000))
  if (mins < 60) return t('marketplace.countdown.minutes', { minutes: mins })
  const h = Math.floor(mins / 60)
  if (h < 48) return t('marketplace.countdown.hours', { hours: h, minutes: mins % 60 })
  return t('marketplace.countdown.days', { days: Math.floor(h / 24), hours: h % 24 })
}

/** "3h 10m left" or "Overdue 20m" against a deadline. */
export function Countdown({ at, now }: { at: string | null; now: number }) {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  if (!at) return <span className="text-foreground-muted">-</span>
  const left = new Date(at).getTime() - now
  const late = left < 0
  const tight = !late && left < 2 * 3600_000
  return (
    <span className={`tabular-nums text-xs font-medium ${late ? 'text-red-600 dark:text-red-400' : tight ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`} title={formatDate(at, locale, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }, timeZone)}>
      {late ? t('marketplace.countdown.overdue', { time: span(t, left) }) : t('marketplace.countdown.left', { time: span(t, left) })}
    </span>
  )
}
