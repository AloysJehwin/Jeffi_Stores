'use client'

import { Tabs } from '@/components/admin/channels/ui'
import { PageHeader } from '@/components/admin/kit'
import { OverviewPanel, useTab } from '../../orders/_components/overview-shared'
import ScanClient from '../ScanClient'
import { SCAN_KPIS } from './overview-kpis'

const TABS = [
  { id: 'scan', label: 'Scanner' },
  { id: 'overview', label: 'Overview' },
] as const
type Tab = (typeof TABS)[number]['id']

// A work screen: the scanner stays the default tab.
export default function ScanTabs() {
  const [tab, setTab] = useTab<Tab>(['scan', 'overview'], 'scan')
  return (
    <div className="flex flex-1 flex-col">
      <div className="px-4 pt-4 sm:px-6 sm:pt-6 bg-surface space-y-5">
        <PageHeader title="QuickScan" description="Scan a packing slip QR to update orders, or a product label QR to view product details" />
        <Tabs tabs={[...TABS]} value={tab} onChange={setTab} />
      </div>
      {tab === 'scan' ? (
        <ScanClient />
      ) : (
        <div className="p-4 sm:p-6">
          <OverviewPanel endpoint="/api/admin/scan/overview" kpis={SCAN_KPIS} />
        </div>
      )}
    </div>
  )
}
