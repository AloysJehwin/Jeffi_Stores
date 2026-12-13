'use client'

import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { PageInsights } from '@/components/admin/insights'
import TeamHubApp from '@/components/team-hub/TeamHubApp'
import type { TeamView } from '@/components/team-hub/shared'
import { subscribeTeamFrames } from '@/lib/client/admin-events-client'
import { ap } from '@/lib/shared/admin-path'
import { teamHubInsights } from './team-hub-insights'

const VIEWS: TeamView[] = ['chat', 'meetings', 'members']

export function viewFor(sp: URLSearchParams): TeamView {
  const v = sp.get('tab') as TeamView | null
  return v && VIEWS.includes(v) ? v : 'chat'
}

const events = (fn: Parameters<typeof subscribeTeamFrames>[0], onStatus?: Parameters<typeof subscribeTeamFrames>[1]) => subscribeTeamFrames(fn, onStatus)

// Chats (default), Meetings and People in one chat-app shell; ?tab= and ?channel= keep deep links working.
export default function TeamHubTabs() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))

  const go = useCallback(
    (v: TeamView, channel?: string | null) => {
      const p = new URLSearchParams()
      p.set('tab', v)
      if (v === 'chat' && channel) p.set('channel', channel)
      router.replace(`${pathname}?${p}`, { scroll: false })
    },
    [router, pathname]
  )

  return (
    <TeamHubApp
      apiBase={ap('/api/admin/team-hub')}
      events={events}
      view={view}
      channelId={view === 'chat' ? sp.get('channel') : null}
      onNavigate={go}
      actions={<PageInsights config={teamHubInsights()} button={{ iconOnly: true, className: 'rounded-full' }} />}
    />
  )
}
