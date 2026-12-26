'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { isListUrl } from '@/lib/admin/filter-url'
import { REPLACEMENT_FIELDS } from '@/lib/filters/fields/returns'
import { useTab } from '../../orders/_components/overview-shared'
import AdminReplacementsClient from '../AdminReplacementsClient'
import ReplacementsOverview from './ReplacementsOverview'

type Tab = 'overview' | 'list'

export default function ReplacementsTabs() {
  const t = useTranslations('admin.commerce')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('replacements.tabs.overview') },
    { id: 'list', label: t('replacements.tabs.list') },
  ]
  // Links carrying list filters (or a bucket) and no tab open the list.
  const [tab, setTab] = useTab<Tab>(['overview', 'list'], 'overview', {
    legacy: sp => (sp.get('bucket') || isListUrl(Object.fromEntries(sp), REPLACEMENT_FIELDS) ? 'list' : null),
  })
  return (
    <TabActionsHost keepLine={tab === 'list'}>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="replacements.tabs">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
        {tab === 'overview' ? <div data-tour="replacements.overview"><ReplacementsOverview /></div> : <AdminReplacementsClient />}
      </div>
    </TabActionsHost>
  )
}
