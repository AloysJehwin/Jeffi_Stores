import { useTranslations } from 'next-intl'
import { LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import CouponFormLoading from '../../_components/CouponFormLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('coupons.title')}>
      <CouponFormLoading footer={false} />
      <div className="min-w-0 rounded-xl border border-border-default bg-surface-elevated">
        <h2 className="px-4 pb-3 pt-4 text-sm font-semibold uppercase tracking-wide text-foreground sm:px-5 sm:pt-5">{t('coupons.eligible.title')}</h2>
        <LoadingTable columns={[t('coupons.eligible.user'), t('coupons.eligible.email'), t('coupons.eligible.redeemed')]} rows={5} bare />
      </div>
    </PageLoading>
  )
}
