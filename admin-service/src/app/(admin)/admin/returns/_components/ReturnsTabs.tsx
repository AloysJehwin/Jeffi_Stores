'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { isListUrl } from '@/lib/admin/filter-url'
import { RETURN_FIELDS } from '@/lib/filters/fields/returns'
import { isEuropeanStore } from '@/lib/legals/europe'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useTab } from '../../orders/_components/overview-shared'
import AdminReturnsClient from '../AdminReturnsClient'
import ReturnsOverview from './ReturnsOverview'
import WithdrawalsClient from './WithdrawalsClient'

type Tab = 'overview' | 'list' | 'withdrawals'

export default function ReturnsTabs() {
  const t = useTranslations('admin.commerce')
  // Declarations of withdrawal come only from a store in Europe's withdrawal page.
  const europe = isEuropeanStore(useStoreConfig().region?.country)
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('returns.tabs.overview') },
    { id: 'list', label: t('returns.tabs.list') },
    ...(europe ? [{ id: 'withdrawals' as const, label: t('returns.tabs.withdrawals') }] : []),
  ]
  // Links carrying list filters (or a bucket) and no tab open the list.
  const [tab, setTab] = useTab<Tab>(tabs.map(x => x.id), 'overview', {
    legacy: sp => (sp.get('bucket') || isListUrl(Object.fromEntries(sp), RETURN_FIELDS) ? 'list' : null),
  })
  return (
    <TabActionsHost keepLine={tab === 'list'}>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="returns.tabs">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
        {tab === 'overview' ? <div data-tour="returns.overview"><ReturnsOverview /></div> : tab === 'withdrawals' ? <WithdrawalsClient /> : <AdminReturnsClient />}
      </div>
    </TabActionsHost>
  )
}
