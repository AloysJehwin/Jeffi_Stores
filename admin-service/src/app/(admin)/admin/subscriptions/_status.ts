import { createFormatters } from '@jeffi/i18n'
import type { StatusMap } from '@/components/admin/kit/status'
import { isSubscriptionInterval } from '@/lib/subscriptions/intervals'

// Tones for the Razorpay subscription statuses (lib/subscriptions/intervals SUBSCRIPTION_STATUS_LABELS).
export const SUBSCRIPTION_STATUS: StatusMap = {
  active: { label: 'Active', tone: 'green' },
  authenticated: { label: 'Starting', tone: 'blue' },
  created: { label: 'Awaiting payment', tone: 'muted' },
  pending: { label: 'Payment retrying', tone: 'amber' },
  halted: { label: 'Payment failed', tone: 'red' },
  paused: { label: 'Paused', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  completed: { label: 'Completed', tone: 'blue' },
  expired: { label: 'Expired', tone: 'muted' },
}

type Translate = (key: string) => string

// i18n-keys: admin.commerce.subscriptions.status.*
export const statusMap = (t: Translate): StatusMap =>
  Object.fromEntries(Object.entries(SUBSCRIPTION_STATUS).map(([k, v]) => [k, { ...v, label: t(`subscriptions.status.${k}`) }]))

// i18n-keys: admin.commerce.subscriptions.interval.*
export const intervalText = (t: Translate, interval: unknown, fallback: string) =>
  isSubscriptionInterval(interval) ? t(`subscriptions.interval.${interval}`) : fallback

export function formatters(locale: string) {
  const f = createFormatters(locale)
  return {
    inr: (n: number) => `₹${f.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    fmtDate: (iso: string | null | undefined) =>
      (iso && f.date(iso, { day: 'numeric', month: 'short', year: 'numeric' })) || '—',
  }
}
