'use client'

import { useCallback, useEffect, useState } from 'react'
import { Card, api, badgeCls, btnGhost, btnPrimary, useActionToast, when } from '@/components/admin/kit'
import GoogleConnectCard, { type GoogleStatus } from './GoogleConnectCard'
import MeetingForm from './MeetingForm'
import type { TeamBase } from './shared'
import { GoogleCardSkeleton, MeetingRowsSkeleton } from './TeamHubSkeletons'

export interface MeetingRow {
  id: string
  title: string
  startsAt: string
  endsAt: string
  createdBy: string | null
  organiserName: string | null
  meetUrl: string | null
  htmlLink: string | null
  synced: boolean
  attendees: { email: string; response: string }[]
}

export interface MeetingsPanelProps extends TeamBase {
  /** Ties new meetings to a channel (its members are invited by default). */
  channelId?: string | null
  me: string
}

const NO_GOOGLE: GoogleStatus = { connected: false, email: null, calendar: false, gmail: false, connectedAt: null, lastError: null }

export default function MeetingsPanel({ apiBase, events, channelId, me }: MeetingsPanelProps) {
  const toast = useActionToast()
  const [meetings, setMeetings] = useState<MeetingRow[]>([])
  const [calendar, setCalendar] = useState<{ id: string; title: string; start: string | null; meetUrl: string | null }[]>([])
  const [google, setGoogle] = useState<GoogleStatus>(NO_GOOGLE)
  const [configured, setConfigured] = useState(false)
  const [adding, setAdding] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<any>(`${apiBase}/meetings`)
      if (!r.ok) return toast.error(r.data.error ?? 'Could not load meetings')
      setMeetings(r.data.meetings)
      setCalendar(r.data.calendar)
      setGoogle(r.data.google)
      setConfigured(r.data.googleConfigured)
    } finally {
      setLoaded(true)
    }
  }, [apiBase, toast])

  useEffect(() => {
    void load()
    return events(f => f.type === 'meeting' && void load(), s => s === 'open' && void load())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, apiBase])

  const cancel = async (id: string) => {
    const r = await api(`${apiBase}/meetings/${id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not cancel')
    toast.success('Meeting cancelled')
    void load()
  }

  return (
    <div className="space-y-3">
      {loaded ? <GoogleConnectCard apiBase={apiBase} status={google} configured={configured} onChanged={() => void load()} /> : <GoogleCardSkeleton />}
      <Card title="Upcoming meetings" action={!adding && <button type="button" className={btnPrimary} onClick={() => setAdding(true)}>New meeting</button>}>
        {adding && <MeetingForm apiBase={apiBase} channelId={channelId} googleConnected={google.calendar} onCancel={() => setAdding(false)} onCreated={() => { setAdding(false); void load() }} />}
        {!loaded && <MeetingRowsSkeleton />}
        <ul className="divide-y divide-border-default">
          {meetings.map(m => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{m.title}</span>
                <span className="block text-xs text-foreground-muted">{when(m.startsAt)} - {m.organiserName ?? 'Someone'} - {m.attendees.length} invited</span>
              </span>
              <span className={badgeCls(m.synced ? 'green' : 'muted')}>{m.synced ? 'On Google Calendar' : 'Saved here'}</span>
              {m.meetUrl && <a className={btnGhost} href={m.meetUrl} target="_blank" rel="noopener noreferrer">Join</a>}
              {m.createdBy === me && <button type="button" className={btnGhost} aria-label={`Cancel ${m.title}`} onClick={() => void cancel(m.id)}>Cancel</button>}
            </li>
          ))}
          {loaded && !meetings.length && <li className="py-3 text-sm text-foreground-muted">Nothing scheduled.</li>}
        </ul>
      </Card>
      {calendar.length > 0 && (
        <Card title="On your Google Calendar">
          <ul className="divide-y divide-border-default">
            {calendar.map(e => (
              <li key={e.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{e.title}</span>
                <span className="text-xs text-foreground-muted">{when(e.start)}</span>
                {e.meetUrl && <a className={btnGhost} href={e.meetUrl} target="_blank" rel="noopener noreferrer">Join</a>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
