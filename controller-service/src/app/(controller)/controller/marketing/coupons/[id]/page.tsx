import { notFound } from 'next/navigation'
import { PageBody } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { listPlans } from '@/lib/tenant-registry'
import { couponTakers, getCoupon } from '@controller/lib/platform-coupons/admin'
import CouponViewClient from '../CouponViewClient'

export const dynamic = 'force-dynamic'

export default async function CouponPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const coupon = await getCoupon((await params).id)
  if (!coupon) notFound()
  const [takers, plans] = await Promise.all([couponTakers(coupon.id), listPlans()])
  return (
    <PageBody>
      <CouponViewClient coupon={coupon} takers={takers} link={`${ecomOrigin()}/?coupon=${coupon.code}`} plans={Object.fromEntries(plans.map(p => [p.slug, p.name]))} />
    </PageBody>
  )
}
