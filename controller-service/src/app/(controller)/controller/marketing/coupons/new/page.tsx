import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { couponPrices } from '@controller/lib/platform-coupons/admin'
import CouponFormClient from '../CouponFormClient'

export const dynamic = 'force-dynamic'

export default async function NewCouponPage() {
  await controllerPageArea('marketing')
  const [t, prices] = await Promise.all([getTranslations('controller.console'), couponPrices()])
  return (
    <PageBody>
      <PageHeader title={t('coupons.new')} back={{ href: '/marketing/coupons', label: t('coupons.title') }} />
      <CouponFormClient prices={prices} />
    </PageBody>
  )
}
