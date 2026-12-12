'use client'

import { useTranslations } from 'next-intl'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { useTab } from '../../orders/_components/overview-shared'
import DelhiveryOverview from './DelhiveryOverview'
import DelhiveryProvidersTab from './DelhiveryProvidersTab'

type Tab = 'overview' | 'pickups' | 'providers'

export default function DelhiveryTabs({ pickups }: { pickups: React.ReactNode }) {
  const t = useTranslations('admin.commerce')
  const [tab, setTab] = useTab<Tab>(['overview', 'pickups', 'providers'], 'overview')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: t('delhivery.tabs.overview') },
    { id: 'pickups', label: t('delhivery.tabs.pickups') },
    { id: 'providers', label: t('delhivery.tabs.providers') },
  ]
  return (
    <TabActionsHost>
      <div className="space-y-5">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
        {tab === 'overview' ? (
          <DelhiveryOverview />
        ) : tab === 'providers' ? (
          <DelhiveryProvidersTab />
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-foreground-secondary">
              {t('delhivery.slotNote')}
            </p>
            {pickups}
          </div>
        )}
      </div>
    </TabActionsHost>
  )
}
