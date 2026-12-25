'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit'
import { isSettingsHubTabId } from '@/lib/admin/settings-hub'
import TeamOverview from './TeamOverview'

type View = 'overview' | 'list'

// Overview is the default tab. Any other query param (the list's own filters and tabs from old
// URLs and links) opens the existing content; ?view= picks explicitly. The Settings hub's own
// ?tab= does not count.
export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('view')
  if (v === 'overview' || v === 'list') return v
  for (const k of sp.keys()) {
    if (k === 'from' || k === 'to' || (k === 'tab' && isSettingsHubTabId(sp.get('tab')))) continue
    return 'list'
  }
  return 'overview'
}

export default function TeamTabs({ children }: { children: React.ReactNode }) {
  const tk = useTranslations('admin.core')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))
  // Keeps ?tab= so the Settings hub stays on this tab.
  const set = (v: View) => {
    const t = sp.get('tab')
    const q = new URLSearchParams()
    if (t) q.set('tab', t)
    q.set('view', v)
    for (const k of ['from', 'to']) if (sp.get(k)) q.set(k, sp.get(k)!)
    tabReplace(`${pathname}?${q}`, { scroll: false })
  }
  return (
    <TabActionsHost>
      <div className="space-y-6 max-md:space-y-4">
        <Tabs
          tabs={[
            { id: 'overview' as View, label: tk('team.tabs.overview') },
            { id: 'list' as View, label: tk('team.tabs.members') },
          ]}
          value={view}
          onChange={set}
        />
        <ListBusy nav={false} busy={tabPending}>
        {view === 'overview' ? (
          <div className="pt-1">
            <TeamOverview />
          </div>
        ) : (
          children
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
