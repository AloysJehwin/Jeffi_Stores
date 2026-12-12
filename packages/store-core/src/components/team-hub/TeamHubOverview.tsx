'use client'

import { useCallback, useEffect, useState } from 'react'
import { Card, Kpi, KpiGrid, api, count, when } from '@/components/admin/kit'
import type { TeamBase } from './shared'

interface Data {
  online: number
  members: number
  unread: number
  channels: number
  upcomingMeetings: number
  busiest: { name: string; messages: number }[]
  nextMeetings: { id: string; title: string; startsAt: string; meetUrl: string | null }[]
}

export default function TeamHubOverview({ apiBase, events }: TeamBase) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const r = await api<Data>(`${apiBase}/overview`)
    if (r.ok) setData(r.data)
    else setError(r.data.error ?? 'Could not load the overview')
  }, [apiBase])
  useEffect(() => {
    void load()
    return events(f => (f.type === 'message' || f.type === 'read' || f.type === 'meeting') && void load(), s => s === 'open' && void load())
  }, [events, load])

  if (error) return <p role="alert" className="text-sm text-red-500">{error}</p>
  if (!data) return <p className="text-sm text-foreground-muted">Loading...</p>
  return (
    <div className="space-y-3">
      <KpiGrid>
        <Kpi label="Online now" value={`${data.online} / ${data.members}`} />
        <Kpi label="Unread" value={count(data.unread)} />
        <Kpi label="Conversations" value={count(data.channels)} />
        <Kpi label="Upcoming meetings" value={count(data.upcomingMeetings)} />
      </KpiGrid>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Card title="Next meetings">
          <ul className="divide-y divide-border-default">
            {data.nextMeetings.map(m => (
              <li key={m.id} className="flex justify-between gap-2 py-2 text-sm">
                <span className="truncate">{m.title}</span>
                <span className="text-xs text-foreground-muted">{when(m.startsAt)}</span>
              </li>
            ))}
            {!data.nextMeetings.length && <li className="py-2 text-sm text-foreground-muted">Nothing scheduled.</li>}
          </ul>
        </Card>
        <Card title="Most active this week">
          <ul className="divide-y divide-border-default">
            {data.busiest.map(b => (
              <li key={b.name} className="flex justify-between py-2 text-sm"><span>{b.name}</span><span>{count(b.messages)}</span></li>
            ))}
            {!data.busiest.length && <li className="py-2 text-sm text-foreground-muted">No messages this week.</li>}
          </ul>
        </Card>
      </div>
    </div>
  )
}
