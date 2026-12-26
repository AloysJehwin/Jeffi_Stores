import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { couponPrices, getCoupon } from '@controller/lib/platform-coupons/admin'
import CouponFormClient from '../../CouponFormClient'

export const dynamic = 'force-dynamic'

export default async function EditCouponPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const { id } = await params
  const [t, coupon, prices] = await Promise.all([getTranslations('controller.console'), getCoupon(id), couponPrices()])
  if (!coupon) notFound()
  return (
    <PageBody>
      <PageHeader title={t('coupons.form.editTitle', { code: coupon.code })} back={{ href: `/marketing/coupons/${id}`, label: coupon.code }} />
      <CouponFormClient coupon={coupon} prices={prices} />
    </PageBody>
  )
}
