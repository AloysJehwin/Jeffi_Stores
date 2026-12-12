'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { TabActionsHost, Tabs, api } from '@/components/admin/kit'
import TeamHubChat from '@/components/team-hub/TeamHubChat'
import TeamHubOverview from '@/components/team-hub/TeamHubOverview'
import MeetingsPanel from '@/components/team-hub/MeetingsPanel'
import MembersDirectory from '@/components/team-hub/MembersDirectory'
import { controllerTeamEvents } from './team-events'

type View = 'overview' | 'chat' | 'meetings' | 'members'
const VIEWS: View[] = ['overview', 'chat', 'meetings', 'members']
const API_BASE = '/api/controller/team-hub'

export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('tab') as View | null
  return v && VIEWS.includes(v) ? v : 'overview'
}

// Overview (default), Chat, Meetings and Members, switched with ?tab= like the store admin's Team hub.
export default function TeamHubClient() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))
  const [me, setMe] = useState('')

  useEffect(() => {
    void api<{ me: string }>(`${API_BASE}/members`).then(r => r.ok && setMe(r.data.me))
  }, [])

  const go = useCallback(
    (v: View, extra?: Record<string, string>) => {
      const p = new URLSearchParams()
      p.set('tab', v)
      Object.entries(extra ?? {}).forEach(([k, val]) => p.set(k, val))
      router.replace(`${pathname}?${p}`, { scroll: false })
    },
    [router, pathname]
  )

  return (
    <TabActionsHost>
      <div className="space-y-4">
        <Tabs
          tabs={[
            { id: 'overview' as View, label: 'Overview' },
            { id: 'chat' as View, label: 'Chat' },
            { id: 'meetings' as View, label: 'Meetings' },
            { id: 'members' as View, label: 'Members' },
          ]}
          value={view}
          onChange={v => go(v)}
        />
        <div className="pt-1">
          {view === 'overview' && <TeamHubOverview apiBase={API_BASE} events={controllerTeamEvents} />}
          {view === 'chat' && <TeamHubChat apiBase={API_BASE} events={controllerTeamEvents} initialChannelId={sp.get('channel')} onChannelChange={id => go('chat', id ? { channel: id } : undefined)} />}
          {view === 'meetings' && <MeetingsPanel apiBase={API_BASE} events={controllerTeamEvents} me={me} />}
          {view === 'members' && <MembersDirectory apiBase={API_BASE} events={controllerTeamEvents} onOpenChat={id => go('chat', { channel: id })} />}
        </div>
      </div>
    </TabActionsHost>
  )
}
