'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { useTab } from '../../orders/_components/overview-shared'
import DelhiveryOverview from './DelhiveryOverview'
import DelhiveryPageClient, { type DeliveryMode } from '../DelhiveryPageClient'

export type CarrierTab = { id: 'delhivery' | 'shiprocket'; label: string; mode: DeliveryMode }
type Warehouse = Parameters<typeof DelhiveryPageClient>[0]['defaultWarehouse']

// One tab per carrier the store can ship with, after the overview.
export default function DelhiveryTabs({ carriers, defaultWarehouse }: { carriers: CarrierTab[]; defaultWarehouse: Warehouse }) {
  const t = useTranslations('admin.commerce')
  const ids = ['overview', ...carriers.map(c => c.id)] as string[]
  const [tab, setTab] = useTab<string>(ids, 'overview', { legacy: sp => (sp.get('tab') === 'pickups' ? (carriers[0]?.id ?? null) : null) })
  const tabs = [{ id: 'overview', label: t('delhivery.tabs.overview') }, ...carriers.map(c => ({ id: c.id, label: c.label }))]
  const active = carriers.find(c => c.id === tab)
  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="delhivery.tabs">
          <Tabs tabs={tabs} value={tab} onChange={setTab} />
        </div>
        {active ? (
          <div className="space-y-4">
            <p className="text-sm text-foreground-secondary">{t('delhivery.slotNote')}</p>
            <DelhiveryPageClient key={active.id} carrier={active.id} carrierLabel={active.label} deliveryMode={active.mode} defaultWarehouse={defaultWarehouse} />
          </div>
        ) : (
          <div data-tour="delhivery.overview">
            <DelhiveryOverview />
          </div>
        )}
      </div>
    </TabActionsHost>
  )
}
