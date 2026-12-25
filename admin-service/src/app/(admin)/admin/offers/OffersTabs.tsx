'use client'

import { useSearchParams, usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { ListBusy, useListNav } from '@/components/admin/kit'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import OffersClient from './OffersClient'
import OffersListClient from './OffersListClient'
import OffersOverview from './OffersOverview'

type Tab = 'overview' | 'bank' | 'offers' | 'drafts'

export default function OffersTabs({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.commerce')
  // Bank offers are Razorpay's, so India's.
  const india = useStoreIsIndia()
  const allTabs: { id: Tab; label: React.ReactNode }[] = [
    { id: 'overview', label: t('offers.tabs.overview') },
    { id: 'bank', label: t('offers.tabs.bank') },
    { id: 'offers', label: t('offers.tabs.offers') },
    { id: 'drafts', label: <DraftsTabLabel type="offer" /> },
  ]
  const tabs = india ? allTabs : allTabs.filter(x => x.id !== 'bank')
  const searchParams = useSearchParams()
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const pathname = usePathname()

  const raw = searchParams.get('tab')
  const tab: Tab = raw === 'offers' || (raw === 'bank' && india) || raw === 'drafts' ? raw : 'overview'

  function selectTab(next: Tab) {
    const params = new URLSearchParams(searchParams.toString())
    if (next === 'overview') params.delete('tab')
    else params.set('tab', next)
    const qs = params.toString()
    tabReplace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  return (
    <TabActionsHost>
      <div className="space-y-5 max-md:space-y-4">
        <div data-tour="offers.tabs">
        <Tabs tabs={tabs} value={tab} onChange={selectTab} />
        </div>

        <ListBusy nav={false} busy={tabPending}>
        {tab === 'overview' ? (
          <div data-tour="offers.overview"><OffersOverview /></div>
        ) : tab === 'drafts' ? (
          <PageDrafts type="offer" />
        ) : tab === 'bank' ? (
          <div data-tour="offers.bank"><OffersClient canWrite={canWrite} /></div>
        ) : (
          <OffersListClient canWrite={canWrite} />
        )}
        </ListBusy>
      </div>
    </TabActionsHost>
  )
}
