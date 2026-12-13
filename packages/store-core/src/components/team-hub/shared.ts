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
/** The rounded search/text field of the chat apps. */
export const softField = 'h-9 w-full rounded-lg bg-surface-secondary px-3 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400'
export const iconBtn = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40'
export const pillBtn = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold disabled:opacity-50'
export const chipCls = (on: boolean) =>
  `inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]!.toUpperCase())
    .join('') || '?'

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/** List time: the clock today, else Yesterday, a weekday or the date. */
export const rowTime = (iso: string) => (sameDay(iso, new Date().toISOString()) ? timeLabel(iso) : dayLabel(iso))

export function seenLabel(m: { online?: boolean; lastSeenAt?: string | null } | null | undefined): string {
  if (!m) return ''
  if (m.online) return 'Online'
  if (!m.lastSeenAt) return 'Offline'
  if (sameDay(m.lastSeenAt, new Date().toISOString())) return `Last seen today at ${timeLabel(m.lastSeenAt)}`
  const d = dayLabel(m.lastSeenAt)
  return `Last seen ${d === 'Yesterday' ? 'yesterday' : d}`
}

export const firstName = (name: string) => name.split(/\s+/)[0] || name

const IST = 'Asia/Kolkata'
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: IST })

/** A meeting's day, looking both ways: Today, Tomorrow, a weekday this week, else the date. */
export function meetingDay(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (dayKey(d) === dayKey(now)) return 'Today'
  if (dayKey(d) === dayKey(new Date(+now + 86_400_000))) return 'Tomorrow'
  if (dayKey(d) === dayKey(new Date(+now - 86_400_000))) return 'Yesterday'
  const ahead = +d - +now
  if (ahead > 0 && ahead < 6 * 86_400_000) return d.toLocaleDateString('en-IN', { weekday: 'long', timeZone: IST })
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric', timeZone: IST })
}

export const meetingWhen = (start: string, end?: string | null) => `${meetingDay(start)}, ${timeLabel(start)}${end ? ` – ${timeLabel(end)}` : ''}`
