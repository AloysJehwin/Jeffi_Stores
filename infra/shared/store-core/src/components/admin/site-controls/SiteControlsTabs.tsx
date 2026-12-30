'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { Tabs } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'

export interface SiteControlsTab {
  id: string
  label: string
  content: React.ReactNode
}

// Inactive panels stay mounted (hidden) so KeyboardShortcutControl keeps its conflict registry.
export default function SiteControlsTabs({ tabs }: { tabs: SiteControlsTab[] }) {
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const requested = sp.get('tab')
  const active = tabs.some(t => t.id === requested) ? (requested as string) : tabs[0]?.id
  const set = (id: string) => {
    const next = new URLSearchParams(sp.toString())
    next.set('tab', id)
    tabReplace(`${pathname}?${next.toString()}`, { scroll: false })
  }
  return (
    <div className="space-y-6 max-md:space-y-4">
      <div data-tour="siteControls.tabs">
        <Tabs tabs={tabs.map(t => ({ id: t.id, label: t.label }))} value={active} onChange={set} />
      </div>
      <ListBusy nav={false} busy={tabPending}>
      {tabs.map(t => (
        <div key={t.id} role="tabpanel" data-tour="siteControls.panel" className={t.id === active ? 'space-y-6 max-md:space-y-4' : 'hidden'}>
          {t.content}
        </div>
      ))}
      </ListBusy>
    </div>
  )
}
