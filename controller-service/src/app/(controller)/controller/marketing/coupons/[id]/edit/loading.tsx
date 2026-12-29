import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { CouponFormLoading } from '../../_components/skeletons'

// The title names the coupon, so it shimmers.
export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading back={t('coupons.title')}>
      <CouponFormLoading />
    </PageLoading>
  )
}
