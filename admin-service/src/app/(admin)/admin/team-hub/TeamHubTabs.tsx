'use client'

import { useCallback, useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { TabActionsHost, Tabs, api } from '@/components/admin/kit'
import { PageInsights } from '@/components/admin/insights'
import TeamHubChat from '@/components/team-hub/TeamHubChat'
import TeamHubOverview from '@/components/team-hub/TeamHubOverview'
import MeetingsPanel from '@/components/team-hub/MeetingsPanel'
import MembersDirectory from '@/components/team-hub/MembersDirectory'
import { subscribeTeamFrames } from '@/lib/client/admin-events-client'
import { ap } from '@/lib/shared/admin-path'
import { teamHubInsights } from './team-hub-insights'

type View = 'overview' | 'chat' | 'meetings' | 'members'
const VIEWS: View[] = ['overview', 'chat', 'meetings', 'members']

export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('tab') as View | null
  return v && VIEWS.includes(v) ? v : 'overview'
}

const events = (fn: Parameters<typeof subscribeTeamFrames>[0], onStatus?: Parameters<typeof subscribeTeamFrames>[1]) => subscribeTeamFrames(fn, onStatus)

// Overview (default), Chat, Meetings and Members, switched with ?tab= like the other admin sections.
export default function TeamHubTabs() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))
  const apiBase = ap('/api/admin/team-hub')
  const [me, setMe] = useState('')

  useEffect(() => {
    void api<{ me: string }>(`${apiBase}/members`).then(r => r.ok && setMe(r.data.me))
  }, [apiBase])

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
          {view === 'overview' && (
            <div className="space-y-3">
              <div className="flex justify-end"><PageInsights config={teamHubInsights()} /></div>
              <TeamHubOverview apiBase={apiBase} events={events} />
            </div>
          )}
          {view === 'chat' && <TeamHubChat apiBase={apiBase} events={events} initialChannelId={sp.get('channel')} onChannelChange={id => go('chat', id ? { channel: id } : undefined)} />}
          {view === 'meetings' && <MeetingsPanel apiBase={apiBase} events={events} me={me} />}
          {view === 'members' && <MembersDirectory apiBase={apiBase} events={events} onOpenChat={id => go('chat', { channel: id })} />}
        </div>
      </div>
    </TabActionsHost>
  )
}
