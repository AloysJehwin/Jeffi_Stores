'use client'

import { useCallback } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import type { TeamHubFeatures } from '@/components/team-hub/hooks'
import TeamHubApp from '@/components/team-hub/TeamHubApp'
import type { TeamView } from '@/components/team-hub/shared'
import { controllerTeamEvents } from './team-events'

const VIEWS: TeamView[] = ['chat', 'meetings', 'members']
const API_BASE = '/api/controller/team-hub'
// The controller only gets the new uploads and voice notes; records, tasks, pins, forward, search and media are store-admin only.
const FEATURES: TeamHubFeatures = { records: false, tasks: false, pins: false, forward: false, search: false, media: false, moderate: false }
const MODERATOR: TeamHubFeatures = { ...FEATURES, moderate: true }

export function viewFor(sp: URLSearchParams): TeamView {
  const v = sp.get('tab') as TeamView | null
  return v && VIEWS.includes(v) ? v : 'chat'
}

// Chats (default), Meetings and People in one chat-app shell, like the store admin's Team hub.
export default function TeamHubClient({ moderate = false }: { moderate?: boolean }) {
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

  return <TeamHubApp apiBase={API_BASE} events={controllerTeamEvents} view={view} channelId={view === 'chat' ? sp.get('channel') : null} onNavigate={go} features={moderate ? MODERATOR : FEATURES} />
}
