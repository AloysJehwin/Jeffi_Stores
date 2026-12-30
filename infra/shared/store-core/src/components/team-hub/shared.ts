import { TIME_ZONE, formatDate, intlTag } from '@jeffi/i18n'
import { inputCls } from '@/components/admin/kit'
import { dayLabel, sameDay, timeLabel } from '@/components/chat/format'

// What every Team hub component takes: where its API lives and how to hear realtime frames.
// The admin app passes /api/admin/team-hub and subscribeTeamFrames (lib/client/admin-events-client); the
// controller passes its own base and stream. `onStatus('open')` fires on each (re)connect, so a component refetches then.
export type TeamStatus = 'open' | 'error' | 'closed'
export interface TeamFrame {
  kind: 'team'
  type: string
  channelId?: string
  [key: string]: any
}
export type TeamEvents = (fn: (frame: TeamFrame) => void, onStatus?: (s: TeamStatus) => void) => () => void

export interface TeamBase {
  apiBase: string
  events: TeamEvents
}

export interface MemberLite {
  adminId: string
  name: string
  email?: string
  online?: boolean
  lastSeenAt?: string | null
}

export interface DirectoryMember {
  adminId: string
  name: string
  email: string
  role: string
  online: boolean
  lastSeenAt: string | null
}

export type TeamView = 'chat' | 'meetings' | 'members'

export const fieldCls = `${inputCls} h-control`
/** The rounded search/text field of the chat apps. phone-controls: keep (textareas share it: [&:not(textarea)] makes only the fields 44 on phones) */
export const softField = 'h-9 max-md:[&:not(textarea)]:h-control w-full rounded-lg bg-surface-secondary px-3 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400'
export const iconBtn = 'flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40'
export const pillBtn = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold disabled:opacity-50'
export const chipCls = (on: boolean) =>
  `inline-flex h-7 max-md:h-control max-md:min-w-control max-md:justify-center shrink-0 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]!.toUpperCase())
    .join('') || '?'

// The hub's words are English. Times read on `timeZone`, the store's clock; the controller has no store, so India's.
const TAG = intlTag('en')
export const clock = (iso: string, timeZone = TIME_ZONE) => new Date(iso).toLocaleTimeString(TAG, { hour: '2-digit', minute: '2-digit', timeZone })
// A record's date may be a calendar day ('2026-12-28'), which formatDate reads the same in every zone.
export const day = (iso: string, timeZone = TIME_ZONE) => formatDate(iso, 'en', { day: 'numeric', month: 'short' }, timeZone)

/** List time: the clock today, else Yesterday, a weekday or the date. */
export const rowTime = (iso: string, timeZone = TIME_ZONE) =>
  sameDay(iso, new Date().toISOString(), timeZone) ? timeLabel(iso, 'en', timeZone) : dayLabel(iso, undefined, 'en', undefined, timeZone)

export function seenLabel(m: { online?: boolean; lastSeenAt?: string | null } | null | undefined, timeZone = TIME_ZONE): string {
  if (!m) return ''
  if (m.online) return 'Online'
  if (!m.lastSeenAt) return 'Offline'
  if (sameDay(m.lastSeenAt, new Date().toISOString(), timeZone)) return `Last seen today at ${timeLabel(m.lastSeenAt, 'en', timeZone)}`
  const d = dayLabel(m.lastSeenAt, undefined, 'en', undefined, timeZone)
  return `Last seen ${d === 'Yesterday' ? 'yesterday' : d}`
}

export const firstName = (name: string) => name.split(/\s+/)[0] || name

const dayKey = (d: Date, timeZone: string) => d.toLocaleDateString('en-CA', { timeZone })

/** A meeting's day, looking both ways: Today, Tomorrow, a weekday this week, else the date. */
export function meetingDay(iso: string, now = new Date(), timeZone = TIME_ZONE): string {
  const d = new Date(iso)
  const key = dayKey(d, timeZone)
  if (key === dayKey(now, timeZone)) return 'Today'
  if (key === dayKey(new Date(+now + 86_400_000), timeZone)) return 'Tomorrow'
  if (key === dayKey(new Date(+now - 86_400_000), timeZone)) return 'Yesterday'
  const ahead = +d - +now
  if (ahead > 0 && ahead < 6 * 86_400_000) return d.toLocaleDateString(TAG, { weekday: 'long', timeZone })
  return d.toLocaleDateString(TAG, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric', timeZone })
}

export const meetingWhen = (start: string, end?: string | null, timeZone = TIME_ZONE) =>
  `${meetingDay(start, undefined, timeZone)}, ${timeLabel(start, 'en', timeZone)}${end ? ` – ${timeLabel(end, 'en', timeZone)}` : ''}`
