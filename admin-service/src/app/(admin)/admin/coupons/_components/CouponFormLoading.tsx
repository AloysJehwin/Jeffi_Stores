'use client'

import { useTranslations } from 'next-intl'
import { currencySymbol } from '@jeffi/i18n'
import { LoadingForm } from '@/components/admin/kit/skeleton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyCurrency } from '@/lib/orders/store-money'

/** CouponForm's sections (main beside aside) while the add / edit page loads. A new coupon has no status section. */
export default function CouponFormLoading({ footer = true, status = true }: { footer?: boolean; status?: boolean }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const currency = currencySymbol(moneyCurrency(useStoreConfig().region?.currency))
  const maxDiscount = india ? t('coupons.form.maxDiscount') : t('coupons.form.maxDiscountCurrency', { currency })
  const minPurchase = india ? t('coupons.form.minPurchase') : t('coupons.form.minPurchaseCurrency', { currency })
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <LoadingForm
            footer={false}
            sections={[
              { title: t('coupons.form.codeAndDiscount'), fields: [t('coupons.form.code'), `${t('coupons.form.discountType')} *`, t('coupons.form.discountValue'), maxDiscount] },
              { title: t('coupons.form.limits'), fields: [minPurchase, t('coupons.form.totalUsageLimit'), t('coupons.form.perUserLimit')], cols: 3 },
              { title: t('coupons.form.description'), fields: [t('coupons.form.couponDescription')], cols: 1 },
            ]}
          />
        </div>
        <LoadingForm
          footer={false}
          sections={[
            ...(status ? [{ title: t('coupons.form.status'), fields: [t('coupons.form.active')], cols: 1 as const }] : []),
            { title: t('coupons.form.validity'), fields: [t('coupons.form.validFrom'), t('coupons.form.validUntil')], cols: 1 },
          ]}
        />
      </div>
      {footer && <LoadingForm sections={[]} />}
    </div>
  )
}
