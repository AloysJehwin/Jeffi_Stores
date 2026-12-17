'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import { ap } from '@/lib/shared/admin-path'
import type { OverviewTab } from '@/lib/overviews/sales-documents'

export default function SubscriptionsTabBar({ value }: { value: OverviewTab }) {
  const sp = useSearchParams()
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const go = (tab: OverviewTab) => {
    const p = new URLSearchParams(sp.toString())
    p.set('tab', tab)
    router.replace(ap(`/admin/subscriptions?${p}`), { scroll: false })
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
