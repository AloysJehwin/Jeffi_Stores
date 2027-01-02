'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '@/components/admin/kit'
import type { DirectoryMember, TeamEvents } from './shared'

export interface ChannelRow {
  id: string
  kind: 'dm' | 'group'
  name: string
  topic?: string | null
  unread: number
  muted?: boolean
  members?: { adminId: string; name: string }[]
  role?: 'owner' | 'member'
  lastMessage: { body: string; authorName: string; createdAt: string } | null
  lastMessageAt?: string | null
}

export interface MeetingRow {
  id: string
  channelId?: string | null
  title: string
  description?: string | null
  startsAt: string
  endsAt: string
  createdBy: string | null
  organiserName: string | null
  meetUrl: string | null
  htmlLink: string | null
  synced: boolean
  attendees: { adminId?: string | null; email: string; response: string }[]
}

export interface CalendarRow {
  id: string
  title: string
  start: string | null
  meetUrl: string | null
}

export interface GoogleStatus {
  connected: boolean
  email: string | null
  calendar: boolean
  gmail: boolean
  connectedAt: string | null
  lastError: string | null
}

export const NO_GOOGLE: GoogleStatus = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }

/** The team with presence: refreshed each minute and on presence frames. */
export function useTeamMembers(apiBase: string, events: TeamEvents) {
  const [members, setMembers] = useState<DirectoryMember[]>([])
  const [me, setMe] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api<{ members: DirectoryMember[]; me: string }>(`${apiBase}/members`)
      if (!r.ok) return setError(r.data.error ?? 'Could not load members')
      setMembers(r.data.members)
      setMe(r.data.me)
      setError(null)
    } finally {
      setLoaded(true)
    }
  }, [apiBase])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 60_000)
    const off = events(
      f => {
        if (f.type !== 'presence') return
        setMembers(list => list.map(m => (m.adminId === f.adminId ? { ...m, online: !!f.online, lastSeenAt: f.at ?? m.lastSeenAt } : m)))
      },
      s => s === 'open' && void load()
    )
    return () => {
      clearInterval(timer)
      off()
    }
  }, [events, load])

  return { members, me, loaded, error, reload: load }
}

/** The caller's conversations, newest first; reloaded on message, read and channel frames. */
export function useTeamChannels(apiBase: string, events: TeamEvents, enabled = true) {
  const [rows, setRows] = useState<ChannelRow[]>([])
  const [loaded, setLoaded] = useState(!enabled)

  const load = useCallback(async () => {
    try {
      const r = await api<{ channels: ChannelRow[] }>(`${apiBase}/channels`)
      if (r.ok) setRows(r.data.channels)
    } finally {
      setLoaded(true)
    }
  }, [apiBase])

  useEffect(() => {
    if (!enabled) return
    void load()
    return events(
      f => (f.type === 'message' || f.type === 'channel' || f.type === 'read' || f.type === 'message_deleted' || f.type === 'cleared') && void load(),
      s => s === 'open' && void load()
    )
  }, [events, load, enabled])

  const clearUnread = useCallback((id: string) => setRows(list => list.map(c => (c.id === id && c.unread ? { ...c, unread: 0 } : c))), [])
  return { rows, loaded, reload: load, clearUnread }
}

/** Meetings, the member's own calendar and their Google link. Loads once `enabled`, then follows meeting frames. */
export function useTeamMeetings(apiBase: string, events: TeamEvents, enabled = true) {
  const [meetings, setMeetings] = useState<MeetingRow[]>([])
  const [calendar, setCalendar] = useState<CalendarRow[]>([])
  const [google, setGoogle] = useState<GoogleStatus>(NO_GOOGLE)
  const [configured, setConfigured] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wanted, setWanted] = useState(enabled)
  if (enabled && !wanted) setWanted(true)

  const load = useCallback(async () => {
    try {
      const r = await api<any>(`${apiBase}/meetings`)
      if (!r.ok) return setError(r.data.error ?? 'Could not load meetings')
      setMeetings(r.data.meetings ?? [])
      setCalendar(r.data.calendar ?? [])
      setGoogle(r.data.google ?? NO_GOOGLE)
      setConfigured(!!r.data.googleConfigured)
      setError(null)
    } finally {
      setLoaded(true)
    }
  }, [apiBase])

  useEffect(() => {
    if (!wanted) return
    void load()
    return events(f => f.type === 'meeting' && void load(), s => s === 'open' && void load())
  }, [events, load, wanted])

  return { meetings, calendar, google, configured, loaded, error, reload: load }
}

/** Which parts of the hub a host turns on. The controller only gets uploads; the admin gets everything. */
export interface TeamHubFeatures {
  records: boolean
  tasks: boolean
  pins: boolean
  forward: boolean
  search: boolean
  media: boolean
  /** The viewer may delete anyone's messages (the store's owner, a controller administrator). */
  moderate: boolean
}

export const ALL_FEATURES: TeamHubFeatures = { records: true, tasks: true, pins: true, forward: true, search: true, media: true, moderate: false }

export const TeamFeaturesContext = createContext<TeamHubFeatures>(ALL_FEATURES)
export const useTeamFeatures = () => useContext(TeamFeaturesContext)
