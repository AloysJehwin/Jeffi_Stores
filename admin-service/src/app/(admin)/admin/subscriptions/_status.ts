import { createFormatters } from '@jeffi/i18n'
import type { UnitWord } from '@jeffi/api-contracts/src/sold-as'
import type { StatusMap } from '@/components/admin/kit/status'
import { isSubscriptionInterval } from '@/lib/subscriptions/intervals'
import { INDIA_REGION } from '@/lib/region/store-region'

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

/** What each delivery holds, after the plan: "× 2", or "× 2 box" when billed by the pack. Nothing for one piece. */
export const countText = (quantity: unknown, unit: unknown, word: UnitWord) =>
  unit ? ` × ${Number(quantity)} ${word(String(unit))}` : Number(quantity) > 1 ? ` × ${Number(quantity)}` : ''

// Razorpay subscriptions run only in India (their scopes are masked elsewhere), so rupees and India's clock.
export function formatters(locale: string) {
  const f = createFormatters(locale, { currency: INDIA_REGION.currency, timeZone: INDIA_REGION.timeZone })
  return {
    inr: (n: number) => f.money(n, { fractionDigits: 2 }),
    fmtDate: (iso: string | null | undefined) =>
      (iso && f.date(iso, { day: 'numeric', month: 'short', year: 'numeric' })) || '—',
  }
}
