'use client'

import { useEffect } from 'react'
import { useLocale } from 'next-intl'
import { trackRecentlyViewed } from './RecentlyViewed'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { Ribbon } from '@/lib/catalog/ribbon'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'

interface Props {
  id: string
  name: string
  slug: string
  price: number
  hasVariants?: boolean
  /** The pack `price` is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp?: number | null
  /** The 30-day prior price on the price's basis, shown with the struck MRP. */
  prior?: ShownPrior | null
  brand?: string | null
  inStock?: boolean
  digital?: boolean
  image: string | null
  categoryId?: string | null
  /** The owner's ribbon (ownerRibbon); undefined keeps the automatic labels. */
  ribbon?: Ribbon | null
}

export default function TrackRecentlyViewed({ id, name, slug, price, hasVariants, pack, mrp, prior, brand, inStock, digital, image, categoryId, ribbon }: Props) {
  const locale = useLocale()
  useEffect(() => {
    trackRecentlyViewed({
      id,
      name,
      slug,
      price,
      ...(hasVariants ? { hasVariants } : {}),
      ...(pack ? { pack } : {}),
      mrp: mrp ?? null,
      prior,
      brand: brand ?? null,
      inStock: inStock ?? true,
      ...(digital ? { digital } : {}),
      image,
      categoryId: categoryId ?? null,
      ...(ribbon !== undefined ? { ribbon } : {}),
    }, locale)
  }, [id, name, slug, price, hasVariants, pack?.unit, pack?.factor, mrp, prior?.price, prior?.since, brand, inStock, digital, image, categoryId, ribbon, locale])

  return null
}
