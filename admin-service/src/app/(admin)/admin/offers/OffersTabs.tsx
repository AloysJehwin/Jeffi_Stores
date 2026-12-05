'use client'

import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Tabs } from '@/components/admin/channels/ui'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import OffersClient from './OffersClient'
import OffersListClient from './OffersListClient'
import OffersOverview from './OffersOverview'

type Tab = 'overview' | 'bank' | 'offers' | 'drafts'

export default function OffersTabs({ canWrite }: { canWrite: boolean }) {
  const t = useTranslations('admin.commerce')
  const tabs: { id: Tab; label: React.ReactNode }[] = [
    { id: 'overview', label: t('offers.tabs.overview') },
    { id: 'bank', label: t('offers.tabs.bank') },
    { id: 'offers', label: t('offers.tabs.offers') },
    { id: 'drafts', label: <DraftsTabLabel type="offer" /> },
  ]
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const raw = searchParams.get('tab')
  const tab: Tab = raw === 'offers' || raw === 'bank' || raw === 'drafts' ? raw : 'overview'

  function selectTab(next: Tab) {
    const params = new URLSearchParams(searchParams.toString())
    if (next === 'overview') params.delete('tab')
    else params.set('tab', next)
    if (next !== 'overview') {
      params.delete('from')
      params.delete('to')
    }
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }

  return (
    <div className="space-y-5">
      <Tabs tabs={tabs} value={tab} onChange={selectTab} />

      {tab === 'overview' ? (
        <OffersOverview />
      ) : tab === 'drafts' ? (
        <PageDrafts type="offer" />
      ) : tab === 'bank' ? (
        <OffersClient canWrite={canWrite} />
      ) : (
        <OffersListClient canWrite={canWrite} />
      )}
    </div>
  )
}
