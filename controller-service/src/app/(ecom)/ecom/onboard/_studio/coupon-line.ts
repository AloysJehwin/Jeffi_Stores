import { useTranslations } from 'next-intl'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import type { DesignQuote } from './api'

/** "Coupon START50: −₹500" for a design's price the owner's coupon lowers, else null. */
export function useCouponLine(): (line: DesignQuote['ai']) => string | null {
  const t = useTranslations('controller.ecom')
  const money = usePlatformMoney()
  return line => (line.couponInr ? t('studio.pay.coupon', { code: line.couponCode ?? '', amount: money(line.couponInr, { fractionDigits: 0 }) }) : null)
}
