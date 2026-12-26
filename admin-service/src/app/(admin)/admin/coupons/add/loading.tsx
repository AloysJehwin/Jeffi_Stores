import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import CouponFormLoading from '../_components/CouponFormLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('coupons.title')} title={t('coupons.addPage.title')} description={t('coupons.addPage.description')}>
      <CouponFormLoading status={false} />
    </PageLoading>
  )
}
