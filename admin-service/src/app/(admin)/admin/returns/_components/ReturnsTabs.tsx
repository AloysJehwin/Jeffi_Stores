'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { isListUrl } from '@/lib/admin/filter-url'
import { RETURN_FIELDS } from '@/lib/filters/fields/returns'
import { useTab } from '../../orders/_components/overview-shared'
import AdminReturnsClient from '../AdminReturnsClient'
import ReturnsOverview from './ReturnsOverview'

type Tab = 'overview' | 'list'

export default function ReturnsTabs() {
  const t = useTranslations('admin.commerce')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('returns.tabs.overview') },
    { id: 'list', label: t('returns.tabs.list') },
  ]
  // Links carrying list filters (or a bucket) and no tab open the list.
  const [tab, setTab] = useTab<Tab>(['overview', 'list'], 'overview', {
    legacy: sp => (sp.get('bucket') || isListUrl(Object.fromEntries(sp), RETURN_FIELDS) ? 'list' : null),
  })
  return (
    <TabActionsHost>
      <div className="space-y-5">
        <div data-tour="returns.tabs">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
        {tab === 'overview' ? <div data-tour="returns.overview"><ReturnsOverview /></div> : <AdminReturnsClient />}
      </div>
    </TabActionsHost>
  )
}
