'use client'

import { useTranslations } from 'next-intl'
import { useUnitWord } from '@/components/shared/UnitLabel'
import { packNote, perPack, type SoldPack } from '@jeffi/api-contracts/src/sold-as'
import { useShopperPrices } from './useShopperPrices'

/** A pack's price in the words of the product page: "₹236.00 / box". */
export function usePackPrice() {
  const word = useUnitWord()
  return (price: string, pack?: SoldPack | null) => perPack(price, pack, word)
}

/** A card's price: "₹236.00", "₹236.00 / box", "From ₹236.00 / box" for a product with options. */
export function useCardPrice() {
  const t = useTranslations('storefront.product.bundle')
  const packPrice = usePackPrice()
  return (price: string, of: { hasVariants?: boolean | null; pack?: SoldPack | null }) => {
    const text = packPrice(price, of.pack)
    return of.hasVariants ? t('from', { price: text }) : text
  }
}

/** useCardPrice inside a server-rendered section. `plain` drops forced zeros. */
export function CardPrice({ amount, plain = false, ...of }: { amount: number; plain?: boolean; hasVariants?: boolean | null; pack?: SoldPack | null }) {
  const prices = useShopperPrices()
  return <>{useCardPrice()(plain ? prices.plain(amount) : prices.money(amount), of)}</>
}

/** Under a pack's price, in small: "1 box = 10 pc · Min: 5". */
export default function PackNote({ pack, className = '' }: { pack?: SoldPack | null; className?: string }) {
  const t = useTranslations('ui.quantity')
  const word = useUnitWord()
  const { number } = useShopperPrices()
  if (!pack) return null
  return (
    <p className={`text-[11px] sm:text-[10px] text-foreground-muted ${className}`}>
      {packNote(pack, word, (n, digits) => number(n, { maximumFractionDigits: digits }), value => t('min', { value }))}
    </p>
  )
}
