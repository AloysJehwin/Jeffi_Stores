'use client'

import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import { ListFilters, PageHeader, TabActionsHost, useFilterQuery } from '@/components/admin/kit'
import { isListUrl } from '@/lib/admin/filter-url'
import { PACKING_FIELDS, PACKING_SEARCH } from '@/lib/filters/fields/packing-slips'
import { OverviewPanel, useTab } from '../../orders/_components/overview-shared'
import PackingSlipsClient from '../PackingSlipsClient'
import { PACKING_KPIS } from './overview-kpis'

type Tab = 'overview' | 'slips'

export default function PackingSlipsTabs() {
  const t = useTranslations('admin.commerce')
  // Links carrying slip filters and no tab open the slips tab.
  const [tab, setTab] = useTab<Tab>(['overview', 'slips'], 'overview', {
    legacy: sp => (isListUrl(Object.fromEntries(sp), PACKING_FIELDS) ? 'slips' : null),
  })
  const filters = useFilterQuery(PACKING_FIELDS, { omit: ['from', 'to'] })
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('packingSlips.tabs.overview') },
    { id: 'slips', label: t('packingSlips.tabs.slips') },
  ]
  // i18n-keys: admin.commerce.packingSlips.kpi.*
  const kpis = PACKING_KPIS.map(k => t(`packingSlips.kpi.${k}`))
  const header = (
    <>
      <div className="mb-5">
        <PageHeader title={t('packingSlips.title')} description={t('packingSlips.description')} />
      </div>
      <div className="mb-5" data-tour="packingSlips.tabs">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
      </div>
    </>
  )
  if (tab === 'slips') return <PackingSlipsClient header={header} />
  return (
    <TabActionsHost>
    <div className="p-4 sm:p-6">
      {header}
      {/* The period is the slips list's order date; the strip follows the other filters too. */}
      <div data-tour="packingSlips.overview"><OverviewPanel
        endpoint="/api/admin/packing-slips/overview"
        fallback="7d"
        query={filters}
        kpis={kpis}
        filters={
          <ListFilters entity="packing_slips" fields={PACKING_FIELDS} search={PACKING_SEARCH} period noun={t('packingSlips.ordersNoun')} tab="overview" exportable />
        }
      /></div>
    </div>
    </TabActionsHost>
  )
}
