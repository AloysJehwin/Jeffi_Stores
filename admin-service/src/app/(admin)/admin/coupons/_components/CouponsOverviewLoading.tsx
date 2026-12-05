import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection } from '@/components/admin/kit/skeleton'
import { LoadingAttention, LoadingTableCard } from '../../products/_components/loading-parts'
import { SplitRow } from '@/components/admin/kit'

/** The coupons overview body (below the period bar and filters) while its data loads. */
export default function CouponsOverviewLoading() {
  const t = useTranslations('admin.commerce')
  const code = t('coupons.columns.code')
  const uses = t('coupons.columns.uses')
  const customers = t('coupons.columns.customers')
  const discount = t('coupons.columns.discount')
  const revenue = t('coupons.columns.revenue')
  const used = t('coupons.columns.used')
  return (
    <div className="space-y-4">
      <LoadingKpis labels={[t('coupons.overview.redemptions'), t('coupons.overview.discountGiven'), t('coupons.overview.revenueWithCoupon'), t('coupons.overview.discountRate'), t('coupons.overview.ordersWithCoupon'), t('coupons.overview.activeCoupons')]} />
      <LoadingAttention />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingChart title={t('coupons.overview.redemptionsAndDiscount')} />
        }
        narrow={
          <LoadingSection title={t('coupons.overview.bySource')}>
            <LoadingLines lines={5} />
          </LoadingSection>
        }
      />
      <LoadingTableCard title={t('coupons.overview.topCoupons')} columns={[code, t('coupons.columns.source'), uses, customers, discount, revenue]} numeric={[uses, customers, discount, revenue]} section />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingTableCard title={t('coupons.overview.expiringSoon')} columns={[code, t('coupons.columns.expires'), used]} numeric={[used]} section rows={4} />
        <LoadingTableCard title={t('coupons.overview.neverUsed')} columns={[code, t('coupons.columns.created')]} section rows={4} />
      </div>
    </div>
  )
}
