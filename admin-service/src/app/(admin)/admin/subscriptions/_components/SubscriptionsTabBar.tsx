'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import { useListNav } from '@/components/admin/kit'
import { ap } from '@/lib/shared/admin-path'
import type { OverviewTab } from '@/lib/overviews/sales-documents'

export default function SubscriptionsTabBar({ value }: { value: OverviewTab }) {
  const sp = useSearchParams()
  // The page's lists (the list tab's table) dim until the other tab commits.
  const { replace: tabReplace } = useListNav()
  const t = useTranslations('admin.commerce')
  const go = (tab: OverviewTab) => {
    const p = new URLSearchParams(sp.toString())
    p.set('tab', tab)
    tabReplace(ap(`/admin/subscriptions?${p}`), { scroll: false })
  }
  return (
    <div className="mb-5" data-tour="subscriptions.tabs">
      <Tabs
        tabs={[
          { id: 'overview', label: t('subscriptions.tabs.overview') },
          { id: 'list', label: t('subscriptions.tabs.list') },
        ]}
        value={value}
        onChange={go}
      />
    </div>
  )
}
