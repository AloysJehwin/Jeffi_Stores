'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import ShelvingOverview from './ShelvingOverview'
import { ListBusy, PageHeader, useListNav } from '@/components/admin/kit'

type View = 'overview' | 'list'

// Overview is the default tab. Any other query param (the list's own filters and tabs from old
// URLs and links) opens the existing content; ?view= picks explicitly.
export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('view')
  if (v === 'overview' || v === 'list') return v
  for (const k of sp.keys()) if (k !== 'from' && k !== 'to') return 'list'
  return 'overview'
}

export default function ShelvingTabs({ children }: { children: React.ReactNode }) {
  const t = useTranslations('admin.commerce')
  const sp = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()
  const view = viewFor(new URLSearchParams(sp.toString()))
  const set = (v: View) => {
    const q = new URLSearchParams({ view: v })
    for (const k of ['from', 'to']) if (sp.get(k)) q.set(k, sp.get(k)!)
    tabReplace(`${pathname}?${q}`, { scroll: false })
  }
  return (
    <TabActionsHost>
    <div className="h-full flex flex-col">
      <div className="px-4 sm:px-6 pt-4 sm:pt-6 shrink-0 space-y-5 max-md:space-y-4">
        <PageHeader title={t('shelving.title')} description={t('shelving.description')} />
        <div data-tour="shelving.tabs">
        <Tabs
          tabs={[
            { id: 'overview' as View, label: t('shelving.tabs.overview') },
            { id: 'list' as View, label: t('shelving.tabs.locations') },
          ]}
          value={view}
          onChange={set}
        />
        </div>
      </div>
      <ListBusy nav={false} busy={tabPending} className="flex-1 min-h-0 flex flex-col" innerClassName="flex-1 min-h-0 flex flex-col">
      {view === 'overview' ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6" data-tour="shelving.overview">
          <ShelvingOverview />
        </div>
      ) : (
        children
      )}
      </ListBusy>
    </div>
    </TabActionsHost>
  )
}
