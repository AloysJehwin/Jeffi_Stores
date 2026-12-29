'use client'

import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useAuth } from '@/contexts/AuthContext'
import { applyDiscount } from '@/lib/catalog/pricing'

interface Props {
  price: number
  categoryId?: string
}

export default function BusinessPriceBadge({ price, categoryId }: Props) {
  const { user } = useAuth()
  const t = useTranslations('storefront')
  const prices = useShopperPrices()

  if (!user?.isBusiness || user.approvalStatus !== 'approved' || !categoryId) return null
  if (!user.businessDiscountMap) return null

  const discountPct = user.businessDiscountMap[categoryId] ?? 0
  if (discountPct <= 0) return null

  const discountedPrice = applyDiscount(price, discountPct)

  return (
    <div className="mt-3 pt-3 border-t border-accent-200 dark:border-accent-800 flex items-center gap-3 flex-wrap">
      <div className="flex items-center gap-1.5">
        <span className="ui-badge text-xs font-semibold px-2 py-0.5 rounded-full bg-accent-100 dark:bg-accent-900/40 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700">
          {t('product.price.businessOff', { percent: discountPct })}
        </span>
        <span className="text-lg font-bold text-accent-600 dark:text-accent-400">
          {prices.amount(discountedPrice, amount => t('product.price.rupees', { amount }))}
        </span>
      </div>
      <span className="text-xs text-foreground-muted">{t('product.price.businessNote')}</span>
    </div>
  )
}
