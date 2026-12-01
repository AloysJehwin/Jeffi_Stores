// WhatsApp's 24-hour customer-service window: free-form replies only while it is open.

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
