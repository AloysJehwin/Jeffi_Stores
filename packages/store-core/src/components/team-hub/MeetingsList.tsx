'use client'

import { CalendarDays, Video } from 'lucide-react'
import { formatDate } from '@jeffi/i18n'
import { timeLabel } from '@/components/chat/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import GoogleConnectCard from './GoogleConnectCard'
import type { CalendarRow, GoogleStatus, MeetingRow } from './hooks'
import { meetingDay, meetingWhen } from './shared'
import { GoogleCardSkeleton, MeetingRowsSkeleton } from './TeamHubSkeletons'

export interface MeetingsListProps {
  apiBase: string
  meetings: MeetingRow[]
  calendar: CalendarRow[]
  google: GoogleStatus
  configured: boolean
  loaded: boolean
  activeId: string | null
  onSelect: (id: string) => void
  onReload: () => void
}

/** A small calendar leaf: month over day. */
function DateTile({ iso, live, timeZone }: { iso: string; live?: boolean; timeZone?: string }) {
  return (
    <span aria-hidden className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl border ${live ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-border-default bg-surface text-foreground'}`}>
      <span className="text-[9px] font-semibold uppercase leading-none tracking-wide text-primary-600 dark:text-primary-400">{formatDate(iso, 'en', { month: 'short' }, timeZone)}</span>
      <span className="mt-0.5 text-base font-semibold leading-none tabular-nums">{formatDate(iso, 'en', { day: 'numeric' }, timeZone)}</span>
    </span>
  )
}

export const isLive = (m: Pick<MeetingRow, 'startsAt' | 'endsAt'>, now = Date.now()) => +new Date(m.startsAt) <= now && now < +new Date(m.endsAt)

/** The Meetings view of the list pane: the Google link, upcoming meetings, then the member's own calendar. */
export default function MeetingsList({ apiBase, meetings, calendar, google, configured, loaded, activeId, onSelect, onReload }: MeetingsListProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const now = Date.now()
  const upcoming = meetings.filter(m => +new Date(m.endsAt) > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const past = meetings.filter(m => +new Date(m.endsAt) <= now).sort((a, b) => b.startsAt.localeCompare(a.startsAt))
  const shown = [...upcoming, ...past]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {loaded ? <GoogleConnectCard apiBase={apiBase} status={google} configured={configured} onChanged={onReload} /> : <GoogleCardSkeleton />}
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border-default">
        <h2 className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">Upcoming meetings</h2>
        {!loaded && <MeetingRowsSkeleton />}
        <ul>
          {shown.map(m => {
            const live = isLive(m, now)
            const done = +new Date(m.endsAt) <= now
            const active = m.id === activeId
            return (
              <li key={m.id} className={`border-b border-border-default/40 ${active ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'} ${done ? 'opacity-60' : ''}`}>
                <button type="button" aria-current={active ? 'true' : undefined} onClick={() => onSelect(m.id)} className="flex w-full items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
                  <DateTile timeZone={timeZone} iso={m.startsAt} live={live} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 truncate text-[15px] font-medium text-foreground">{m.title}</span>
                      {live && <span className="ms-auto shrink-0 rounded-full bg-emerald-500 px-1.5 text-[10px] font-semibold text-white">Now</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-foreground-muted">
                      {meetingWhen(m.startsAt, m.endsAt, timeZone)} · {m.attendees.length} invited
                    </span>
                  </span>
                  {m.meetUrl && !done && <Video className="h-4 w-4 shrink-0 text-primary-500" aria-label="Has a Meet link" />}
                </button>
              </li>
            )
          })}
          {loaded && !meetings.length && (
            <li className="p-8 text-center text-sm text-foreground-muted">
              <CalendarDays className="mx-auto mb-2 h-6 w-6 opacity-50" />
              Nothing scheduled.
            </li>
          )}
        </ul>
        {calendar.length > 0 && (
          <>
            <h2 className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">On your Google Calendar</h2>
            <ul>
              {calendar.map(e => (
                <li key={e.id} className="flex items-center gap-3 border-b border-border-default/40 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{e.title}</span>
                    {e.start && <span className="block text-xs text-foreground-muted">{`${meetingDay(e.start, undefined, timeZone)}, ${timeLabel(e.start, 'en', timeZone)}`}</span>}
                  </span>
                  {e.meetUrl && (
                    <a href={e.meetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 max-md:h-control items-center rounded-lg px-2 text-xs font-semibold text-primary-600 hover:bg-primary-500/10 dark:text-primary-400">
                      Join
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}
