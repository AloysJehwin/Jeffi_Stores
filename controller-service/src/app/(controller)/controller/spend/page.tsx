import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PageHeader } from '@/components/admin/kit/layout'
import { parsePeriod } from '@/lib/overview/period'
import OverviewPeriodBar from '../_components/overview/OverviewPeriodBar'
import { SpendListSection } from './_components/sections'
import { SpendListLoading } from './_components/skeletons'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/** Billing & pricing → Spend: what the platform pays out for each store, Jeffi Stores included. */
export default async function SpendPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('billing')
  const sp = await searchParams
  const t = await getTranslations('controller.console')
  const period = parsePeriod(one(sp.from), one(sp.to))
  const filters = { status: one(sp.status), category: one(sp.category), q: one(sp.q) }
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader title={t('nav.spend')} description={t('spend.description')} />
      <Suspense fallback={null}>
        <OverviewPeriodBar />
      </Suspense>
      <Suspense key={`${period.from}:${period.to}`} fallback={<SpendListLoading />}>
        <SpendListSection period={period} filters={filters} />
      </Suspense>
    </div>
  )
}
