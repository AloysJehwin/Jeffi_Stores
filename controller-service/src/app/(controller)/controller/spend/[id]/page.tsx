import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageHeader } from '@/components/admin/kit/layout'
import { Badge, TabLinks } from '@/components/admin/kit/core'
import { getTenant } from '@/lib/tenant-registry'
import { parsePeriod } from '@/lib/overview/period'
import { PLATFORM_TENANT_ID } from '@controller/lib/overviews/ecom-platform'
import { SPEND_TABS, isSpendCategory, isSpendTab, type SpendTab } from '@controller/lib/overviews/tenant-spend-view'
import { TenantStatus } from '@controller/components/admin/ecom/cells'
import OverviewPeriodBar from '../../_components/overview/OverviewPeriodBar'
import { categoryText, spendHref } from '../_components/palette'
import SpendLinks from '../_components/SpendLinks'
import { StoreSpendSection } from '../_components/sections'
import { StoreSpendLoading } from '../_components/skeletons'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One store's spend, Jeffi Stores included: an overview and a tab per category, each with its charts and lines. */
export default async function StoreSpendPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await controllerPageArea('billing')
  const [{ id: raw }, sp] = await Promise.all([params, searchParams])
  if (!UUID.test(raw)) notFound()
  const id = raw.toLowerCase()
  const tenant = await getTenant(id)
  if (!tenant) notFound()
  const t = await getTranslations('controller.console')
  const tabArg = one(sp.tab)
  const tab: SpendTab = isSpendTab(tabArg) ? tabArg : 'overview'
  const period = parsePeriod(one(sp.from), one(sp.to))
  const flagship = id === PLATFORM_TENANT_ID
  const q = { from: one(sp.from), to: one(sp.to) }
  const tabs = SPEND_TABS.map(k => ({ id: k, label: isSpendCategory(k) ? categoryText(t, k) : t('spend.tabs.overview'), href: k === 'overview' ? `/spend/${id}` : `/spend/${id}?tab=${k}` }))
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader
        back={{ href: spendHref('/spend', q), label: t('nav.spend') }}
        title={tenant.display_name || tenant.slug}
        description={t('spend.object.description')}
        badges={
          <>
            {flagship && <Badge tone="blue">{t('spend.flagship')}</Badge>}
            <TenantStatus status={tenant.status} />
          </>
        }
        actions={<SpendLinks id={id} />}
      />
      <TabLinks
        tabs={tabs}
        value={tab}
        actions={
          <Suspense fallback={null}>
            <OverviewPeriodBar />
          </Suspense>
        }
      />
      <Suspense key={`${period.from}:${period.to}:${tab}`} fallback={<StoreSpendLoading />}>
        <StoreSpendSection period={period} id={id} category={isSpendCategory(tab) ? tab : null} ownCourier={!!(tenant.own_delhivery || tenant.own_shiprocket)} />
      </Suspense>
    </div>
  )
}
