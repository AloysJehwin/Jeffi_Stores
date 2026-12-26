// WhatsApp's 24-hour customer-service window: free-form replies only while it is open.
import { ago, sameDay, timeLabel } from '@/components/chat/format'
import { WA_WINDOW_MS } from '@/lib/support/types'
import type { useTranslations } from 'next-intl'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

/** A message this recent reads "Active now". WhatsApp gives no presence, so never "online". */
export const WA_ACTIVE_MS = 3 * 60_000

export interface WindowInfo {
  open: boolean
  remainingMs: number
  /** "Window open · 5h left" / "Window closed · templates only". */
  label: string
}

/** "5h", "1h 20m" under 3h, "40m", "<1m". English without a translator. */
export function leftLabel(ms: number, t?: T): string {
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return t ? t('support.wa.underMinute') : '<1m'
  if (mins < 60) return t ? t('support.wa.minutes', { n: String(mins) }) : `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h < 3 && m) return t ? t('support.wa.hoursMinutes', { h: String(h), m: String(m) }) : `${h}h ${m}m`
  return t ? t('support.wa.hours', { n: String(h) }) : `${h}h`
}

/** Translated twin of chat/format's `ago`, as a whole "Last message … ago" sentence. */
function lastMessage(lastMs: number, now: number, t: T): string {
  const s = Math.max(0, Math.round((now - lastMs) / 1000))
  const time = s < 3600 ? t('support.wa.minutes', { n: String(Math.floor(s / 60)) }) : s < 86_400 ? t('support.wa.hours', { n: String(Math.floor(s / 3600)) }) : t('support.wa.days', { n: String(Math.floor(s / 86_400)) })
  return t('support.wa.lastMessage', { time })
}

export function windowInfo(expiresAt: string | null | undefined, now = Date.now()): WindowInfo {
  const remainingMs = expiresAt ? new Date(expiresAt).getTime() - now : 0
  if (!expiresAt || !(remainingMs > 0)) return { open: false, remainingMs: 0, label: 'Window closed · templates only' }
  return { open: true, remainingMs, label: `Window open · ${leftLabel(remainingMs)} left` }
}

/** What the window says about a WhatsApp contact. It runs 24h from their latest message, so it dates that too.
 *  Its end reads on `timeZone`, the store's clock, as its `country` writes a time. */
export function waStatus(expiresAt: string | null | undefined, now = Date.now(), t?: T, timeZone?: string, country?: string) {
  const { open, remainingMs } = windowInfo(expiresAt, now)
  const lastMs = expiresAt ? new Date(expiresAt).getTime() - WA_WINDOW_MS : null
  const active = lastMs !== null && now - lastMs < WA_ACTIVE_MS
  const activity = lastMs === null ? null : active ? (t ? t('support.wa.activeNow') : 'Active now') : t ? lastMessage(lastMs, now, t) : `Last message ${ago(new Date(lastMs).toISOString(), now)} ago`
  const time = open ? timeLabel(expiresAt!, 'en', timeZone, country) : ''
  const today = open && sameDay(expiresAt!, new Date(now).toISOString(), timeZone)
  const until = today ? time : `${time} tomorrow`
  const templateOnly = t ? t('support.wa.templateOnly') : 'Template only'
  return {
    open,
    remainingMs,
    active,
    activity,
    window: !open ? templateOnly : !t ? `Reply window open until ${until}` : today ? t('support.wa.windowUntil', { time }) : t('support.wa.windowUntilTomorrow', { time }),
    short: !open ? templateOnly : !t ? `Reply until ${until}` : today ? t('support.wa.replyUntil', { time }) : t('support.wa.replyUntilTomorrow', { time }),
  }
}
