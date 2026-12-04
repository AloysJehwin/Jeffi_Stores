// WhatsApp's 24-hour customer-service window: free-form replies only while it is open.
import { ago, sameDay, timeLabel } from '@/components/chat/format'
import { WA_WINDOW_MS } from '@/lib/support/types'

/** A message this recent reads "Active now". WhatsApp gives no presence, so never "online". */
export const WA_ACTIVE_MS = 3 * 60_000

export interface WindowInfo {
  open: boolean
  remainingMs: number
  /** "Window open · 5h left" / "Window closed · templates only". */
  label: string
}

/** "5h", "1h 20m" under 3h, "40m", "<1m". */
export function leftLabel(ms: number): string {
  const mins = Math.floor(ms / 60_000)
  if (mins < 1) return '<1m'
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h < 3 && m ? `${h}h ${m}m` : `${h}h`
}

export function windowInfo(expiresAt: string | null | undefined, now = Date.now()): WindowInfo {
  const remainingMs = expiresAt ? new Date(expiresAt).getTime() - now : 0
  if (!expiresAt || !(remainingMs > 0)) return { open: false, remainingMs: 0, label: 'Window closed · templates only' }
  return { open: true, remainingMs, label: `Window open · ${leftLabel(remainingMs)} left` }
}

/** What the window says about a WhatsApp contact. It runs 24h from their latest message, so it dates that too. */
export function waStatus(expiresAt: string | null | undefined, now = Date.now()) {
  const { open, remainingMs } = windowInfo(expiresAt, now)
  const lastMs = expiresAt ? new Date(expiresAt).getTime() - WA_WINDOW_MS : null
  const active = lastMs !== null && now - lastMs < WA_ACTIVE_MS
  const activity = lastMs === null ? null : active ? 'Active now' : `Last message ${ago(new Date(lastMs).toISOString(), now)} ago`
  const until = open ? `${timeLabel(expiresAt!)}${sameDay(expiresAt!, new Date(now).toISOString()) ? '' : ' tomorrow'}` : null
  return {
    open,
    remainingMs,
    active,
    activity,
    window: until ? `Reply window open until ${until}` : 'Template only',
    short: until ? `Reply until ${until}` : 'Template only',
  }
}
