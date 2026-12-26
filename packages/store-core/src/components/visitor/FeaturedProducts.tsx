'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { mrpDiscountPct } from '@/lib/catalog/pricing'
import { onImgError, responsiveImg } from '@/lib/shared/image-url'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { rowPrior } from '@/lib/catalog/prior-price-shared'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { ribbonPillCls } from '@/components/shared/ribbon-styles'
import { ownerRibbon, type RibbonFields } from '@/lib/catalog/ribbon'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import { useCardPrice } from './PackNote'
import { useShopperPrices } from './useShopperPrices'

interface Product extends RibbonFields {
  id: string
  name: string
  slug: string
  base_price: number
  mrp: number | null
  variant_min_price: number | null
  pack?: SoldPack
  has_variants: boolean
  prior_price?: unknown
  product_images: Array<{ image_url?: string; thumbnail_url: string | null; is_primary: boolean }>
}

export default function FeaturedProducts() {
  const [products, setProducts] = useState<Product[]>([])
  const t = useTranslations('storefront')
  const { gstEnabled } = useStoreConfig().flags
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()

  useEffect(() => {
    fetch('/api/products?sort=popular&limit=4')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.products) setProducts(d.products.slice(0, 4))
      })
      .catch(() => {})
  }, [])

  if (products.length === 0) return null

  return (
    <div className="mt-8">
      <h2 className="ui-heading text-base font-semibold text-foreground mb-3">{t('discovery.alsoLike')}</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {products.map(p => {
          const image = p.product_images?.find(i => i.is_primary) || p.product_images?.[0]
          const price = p.has_variants && p.variant_min_price ? p.variant_min_price : p.base_price
          const mrp = p.mrp ? Number(p.mrp) : null
          const discount = mrpDiscountPct(mrp, price)
          const ribbon = ownerRibbon(p)
          return (
            <Link
              key={p.id}
              href={`/products/${p.slug}`}
              className="ui-card bg-surface-elevated rounded-xl border border-border-default overflow-hidden hover:shadow-md transition-shadow group"
            >
              <div className="relative aspect-square bg-surface overflow-hidden">
                {image ? (
                  <img
                    {...responsiveImg(image.thumbnail_url || image.image_url || '', '(min-width: 768px) 200px, 50vw')}
                    onError={onImgError}
                    alt={p.name}
                    className="w-full h-full object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg
                      className="w-10 h-10 text-foreground-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor" aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1}
                        d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                  </div>
                )}
                {ribbon !== undefined ? (
                  ribbon && (
                    <span className={`${ribbonPillCls(ribbon)} absolute top-2 end-2 text-[10px] font-bold px-1.5 py-0.5 rounded-full`}>
                      {ribbon.text}
                    </span>
                  )
                ) : (
                  discount > 0 && (
                    <span className="ui-badge absolute top-2 end-2 bg-accent-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                      {t('product.price.off', { percent: discount })}
                    </span>
                  )
                )}
              </div>
              <div className="p-3">
                <p className="text-xs font-medium text-foreground line-clamp-2 mb-1 group-hover:text-accent-600 transition-colors">
                  {p.name}
                </p>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-sm font-bold text-foreground">{cardPrice(prices.plain(Number(price)), { hasVariants: p.has_variants, pack: p.pack })}</span>
                  {mrp && mrp > price && (
                    <span className="text-[10px] text-foreground-muted line-through">
                      {prices.plain(mrp)}
                    </span>
                  )}
                </div>
                {/* variant_min_price follows the GST flag; base_price is GST-inclusive */}
                {discount > 0 && <PriorPriceNote compact prior={rowPrior(p, p.has_variants && p.variant_min_price ? gstEnabled : true, Number(price))} />}
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
