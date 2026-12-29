'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ListBusy, TabAction, TabLinks } from '@/components/admin/kit'
import CampaignList from './_components/CampaignList'
import DatasetList from './_components/DatasetList'
import ScenarioList from './_components/ScenarioList'
import SegmentList from './_components/SegmentList'
import UnsubscribeList from './_components/UnsubscribeList'
import { HOME } from './_components/shared'
import { HOME_TABS, type HomeTab } from './_components/tabs'

const NEW: Partial<Record<HomeTab, string>> = { campaigns: `${HOME}/new`, data: `${HOME}/data/new`, segments: `${HOME}/segments/new` }

// Campaigns | Scenarios | Data | Segments | Unsubscribes, driven by ?tab.
export default function CampaignsHomeClient({ tab }: { tab: HomeTab }) {
  const t = useTranslations('controller.marketing')
  const canWrite = useCanWrite('marketing')
  const tabs = HOME_TABS.map(id => ({ id, label: t(`campaigns.tabs.${id}`), href: `${HOME}?tab=${id}` }))
  const target = NEW[tab]
  return (
    <div className="space-y-4">
      <TabLinks tabs={tabs} value={tab} replace />
      {canWrite && target && <TabAction href={target} icon={<Plus className="h-4 w-4" />} label={t(`campaigns.tabs.new.${tab}`)} />}
      {/* No list here is URL-driven, so a page navigation is only ever the tab switch. */}
      <ListBusy>
        {tab === 'campaigns' && <CampaignList canWrite={canWrite} />}
        {tab === 'scenarios' && <ScenarioList canWrite={canWrite} />}
        {tab === 'data' && <DatasetList canWrite={canWrite} />}
        {tab === 'segments' && <SegmentList canWrite={canWrite} />}
        {tab === 'unsubscribes' && <UnsubscribeList canWrite={canWrite} />}
      </ListBusy>
    </div>
  )
}
