import { TIME_ZONE, formatDate, intlTag } from '@jeffi/i18n'
import { SUPPORT_LANGUAGES, languageLabel, type SupportMessage } from '@/lib/support/types'

// Labels read on `timeZone`, the store's clock, English as in its `country`; callers that pass none keep India's.
const dayKey = (d: Date, timeZone: string) => d.toLocaleDateString('en-CA', { timeZone })

/** "Today", "Yesterday", a weekday within the week, else the date. */
export function dayLabel(
  iso: string,
  now = new Date(),
  locale = 'en',
  words = { today: 'Today', yesterday: 'Yesterday' },
  timeZone = TIME_ZONE,
  country?: string,
): string {
  const d = new Date(iso)
  const k = dayKey(d, timeZone)
  if (k === dayKey(now, timeZone)) return words.today
  if (k === dayKey(new Date(now.getTime() - 86_400_000), timeZone)) return words.yesterday
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString(intlTag(locale, country), { weekday: 'long', timeZone })
  return d.toLocaleDateString(intlTag(locale, country), { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric', timeZone })
}

export const sameDay = (a: string, b: string, timeZone = TIME_ZONE) => dayKey(new Date(a), timeZone) === dayKey(new Date(b), timeZone)

export const timeLabel = (iso: string, locale = 'en', timeZone = TIME_ZONE, country?: string) =>
  formatDate(iso, locale, { hour: 'numeric', minute: '2-digit' }, timeZone, country)

export const fullTimeLabel = (iso: string, locale = 'en', timeZone = TIME_ZONE, country?: string) =>
  formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }, timeZone, country)

/** A chat language's name in the page's language; English keeps the list's own label. */
export function languageName(code: string, locale = 'en'): string {
  if (locale === 'en' || !SUPPORT_LANGUAGES.some(l => l.code === code)) return languageLabel(code)
  return new Intl.DisplayNames([intlTag(locale)], { type: 'language' }).of(code) ?? languageLabel(code)
}

export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/** "2m", "1h", "3d" — how long ago, for inbox rows. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86_400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86_400)}d`
}

export function previewOf(m: Pick<SupportMessage, 'text' | 'attachments' | 'payloads'>): string {
  if (m.text) return m.text
  if (m.attachments?.length) return m.attachments.length === 1 ? `Attachment: ${m.attachments[0].name}` : `${m.attachments.length} attachments`
  const p = m.payloads?.[0]
  if (p?.type === 'confirm') return p.title
  if (p?.type === 'orders') return `${p.orders.length} order(s)`
  return ''
}
