import { useTranslations } from 'next-intl'
import { LoadingForm } from '@/components/admin/kit/skeleton'

/** The coupon form's sections with their real labels. Server-safe. */
export function CouponFormLoading() {
  const t = useTranslations('controller.console')
  const f = (k: string) => t(`coupons.form.${k}`)
  return (
    <LoadingForm
      sections={[
        { title: f('basics'), fields: [f('code'), f('name'), f('note')], cols: 3 },
        { title: f('benefits'), fields: [], cols: 1 },
        { title: f('limits'), fields: [f('owners'), f('useDays'), f('firstDay'), f('lastDay')], cols: 2 },
        { title: f('who'), fields: [f('audience')], cols: 1 },
      ]}
    />
  )
}
