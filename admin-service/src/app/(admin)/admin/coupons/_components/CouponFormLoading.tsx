import { useTranslations } from 'next-intl'
import { LoadingForm } from '@/components/admin/kit/skeleton'

/** CouponForm's sections (main beside aside) while the add / edit page loads. */
export default function CouponFormLoading({ footer = true }: { footer?: boolean }) {
  const t = useTranslations('admin.commerce')
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LoadingForm
            footer={false}
            sections={[
              { title: t('coupons.form.codeAndDiscount'), fields: [t('coupons.form.code'), `${t('coupons.form.discountType')} *`, t('coupons.form.discountValue'), t('coupons.form.maxDiscount')] },
              { title: t('coupons.form.limits'), fields: [t('coupons.form.minPurchase'), t('coupons.form.totalUsageLimit'), t('coupons.form.perUserLimit')], cols: 3 },
              { title: t('coupons.form.description'), fields: [t('coupons.form.couponDescription')], cols: 1 },
            ]}
          />
        </div>
        <LoadingForm
          footer={false}
          sections={[
            { title: t('coupons.form.status'), fields: [t('coupons.form.active')], cols: 1 },
            { title: t('coupons.form.validity'), fields: [t('coupons.form.validFrom'), t('coupons.form.validUntil')], cols: 1 },
          ]}
        />
      </div>
      {footer && <LoadingForm sections={[]} />}
    </div>
  )
}
