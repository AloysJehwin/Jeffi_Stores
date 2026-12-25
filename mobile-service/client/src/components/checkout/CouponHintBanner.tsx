import { useState } from 'react'
import { View } from 'react-native'
import { X } from 'lucide-react-native'
import { IconButton, Text, TextButton, TONES } from '../../ui'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'use-intl'
import { getReviewCoupon } from '../../api/cart'
import { useAuthStore } from '../../stores/authStore'
import { moneySign } from '../../lib/format'

// Mirror of controller-service components/visitor/CouponHintBanner.tsx: the coupon earned for a review.
export default function CouponHintBanner({ hidden, onApply }: { hidden: boolean; onApply: (code: string) => void }) {
  const tr = useTranslations('mobile.coupons')
  const user = useAuthStore(s => s.user)
  const [dismissed, setDismissed] = useState(false)
  const { data: coupon } = useQuery({
    queryKey: ['review-coupon', user?.id ?? null],
    queryFn: getReviewCoupon,
    enabled: !!user && !hidden,
    retry: false,
  })
  if (!coupon || dismissed || hidden) return null
  const discount =
    coupon.discount_type === 'percentage' ? tr('terms.percent', { percent: coupon.discount_value }) : tr('terms.amount', { amount: `${moneySign()}${coupon.discount_value}` })

  return (
    <View className={`mb-4 flex-row items-center justify-between gap-3 rounded-field py-2 pl-4 pr-1 ${TONES.warning.bg}`}>
      <Text className={`flex-1 text-sm ${TONES.warning.text}`}>
        {tr.rich('hint.earned', {
          code: coupon.code,
          discount,
          mono: chunks => <Text className="font-bold" style={{ fontFamily: 'monospace' }}>{chunks}</Text>,
        })}
      </Text>
      <View className="shrink-0 flex-row items-center gap-1">
        <TextButton label={tr('hint.apply')} accessibilityLabel={tr('applyA11y', { code: coupon.code })} onPress={() => onApply(coupon.code)} className="self-center" />
        <IconButton icon={X} label={tr('hint.dismiss')} size="sm" onPress={() => setDismissed(true)} />
      </View>
    </View>
  )
}
