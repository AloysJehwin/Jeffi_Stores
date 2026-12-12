import { inputCls } from '@/components/admin/kit'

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
}

export const fieldCls = `${inputCls} h-control`
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]!.toUpperCase())
    .join('') || '?'

export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
export const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
