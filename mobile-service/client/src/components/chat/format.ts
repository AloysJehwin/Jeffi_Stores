import { getTranslations } from '../../i18n'
import { calendarDate } from '../../lib/format'
import type { AttachmentKind } from '../../types/support'

// Chat dates in IST, shifted by hand: Hermes' Intl can't be relied on for timeZone on every device.

const IST_MS = 330 * 60_000
const DAY_MS = 86_400_000

/** A Date whose UTC fields read as the IST wall clock. */
const ist = (t: number) => new Date(t + IST_MS)
const dayKey = (t: number) => ist(t).toISOString().slice(0, 10)
/** A local Date reading as the IST wall clock, for formatting without a time zone. */
const wall = (t: number) => {
  const d = ist(t)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes())
}

/** "Today", "Yesterday", a weekday within the week, else the date. */
export function dayLabel(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime()
  const k = dayKey(t)
  if (k === dayKey(now)) return getTranslations('mobile.chat')('day.today')
  if (k === dayKey(now - DAY_MS)) return getTranslations('mobile.chat')('day.yesterday')
  if (now - t < 6 * DAY_MS) return calendarDate(wall(t), { weekday: 'long' })
  const sameYear = ist(t).getUTCFullYear() === ist(now).getUTCFullYear()
  return calendarDate(wall(t), { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })
}

export const sameDay = (a: string, b: string) => dayKey(new Date(a).getTime()) === dayKey(new Date(b).getTime())

/** "3:05 pm" */
export function timeLabel(iso: string): string {
  return calendarDate(wall(new Date(iso).getTime()), { hour: 'numeric', minute: '2-digit', hour12: true })
}

/** "12 Oct 2026" */
export function shortDate(iso: string): string {
  // Newer ICU writes "Sept" for en-IN.
  return calendarDate(wall(new Date(iso).getTime()), { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\bSept\b/, 'Sep')
}

export function fileSize(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

export const kindOf = (mime: string, name = ''): AttachmentKind =>
  mime.startsWith('image/')
    ? 'image'
    : mime.startsWith('video/')
      ? 'video'
      : mime.startsWith('audio/')
        ? 'audio'
        : mime === 'application/pdf' || /\.pdf$/i.test(name)
          ? 'pdf'
          : /\.(docx?|xlsx?|pptx?|csv|txt)$/i.test(name)
            ? 'doc'
            : 'other'
