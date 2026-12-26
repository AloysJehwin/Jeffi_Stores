import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { listCoupons } from '@controller/lib/platform-coupons/admin'
import CouponsClient from './CouponsClient'

export const dynamic = 'force-dynamic'

type SP = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

// Marketing > Coupons: codes that lower what a store owner pays Jeffi. A shop's own coupons are in its admin panel.
export default async function CouponsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.console')
  const sp = await searchParams
  const filter = { state: one(sp.state), search: one(sp.search) }
  const { coupons, totals } = await listCoupons(filter)
  return (
    <PageBody>
      <PageHeader title={t('coupons.title')} description={t('coupons.description')} />
      <CouponsClient coupons={coupons} totals={totals} filtered={!!(filter.state || filter.search)} />
    </PageBody>
  )
}
