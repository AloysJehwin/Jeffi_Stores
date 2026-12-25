'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { PageHeader } from '@/components/admin/kit'
import { OverviewPanel, useTab } from '../../orders/_components/overview-shared'
import ScanClient from '../ScanClient'
import { SCAN_KPIS } from './overview-kpis'

type Tab = 'scan' | 'overview'

// A work screen: the scanner stays the default tab.
export default function ScanTabs() {
  const t = useTranslations('admin.commerce')
  const [tab, setTab] = useTab<Tab>(['scan', 'overview'], 'scan')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'scan', label: t('scan.tabs.scanner') },
    { id: 'overview', label: t('scan.tabs.overview') },
  ]
  // i18n-keys: admin.commerce.scan.kpi.*
  const kpis = SCAN_KPIS.map(k => t(`scan.kpi.${k}`))
  return (
    <TabActionsHost>
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4 sm:px-6 sm:pt-6 bg-surface space-y-5 max-md:space-y-4">
        <PageHeader title={t('scan.title')} description={t('scan.description')} />
        <div data-tour="scan.tabs">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
      </div>
      {tab === 'scan' ? (
        <ScanClient />
      ) : (
        <div className="p-4 sm:p-6">
          <OverviewPanel endpoint="/api/admin/scan/overview" kpis={kpis} />
        </div>
      )}
    </div>
    </TabActionsHost>
  )
}
