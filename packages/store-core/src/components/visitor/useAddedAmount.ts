'use client'

import { useUnitWord } from '@/components/shared/UnitLabel'
import type { AddedToCart } from '@/contexts/CartContext'
import { useShopperPrices } from './useShopperPrices'

/** What went into the cart in the product page's words, "5 Pack of 4"; null for plain pieces, which each place words itself. */
export function useAddedAmount() {
  const word = useUnitWord()
  const { number } = useShopperPrices()
  return (added: AddedToCart | void): string | null =>
    added?.unit
      ? `${number(added.quantity, { maximumFractionDigits: 3 })} ${word(added.unit.display_label ?? added.unit.unit, added.unit.dimension)}`
      : null
}
