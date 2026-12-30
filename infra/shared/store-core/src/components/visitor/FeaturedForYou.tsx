'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import ProductCard from '@/components/visitor/ProductCard'
import BusinessProductCard from '@/components/business/ProductCard'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import type { Ribbon } from '@/lib/catalog/ribbon'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'

interface CardProps {
  id: string
  name: string
  slug: string
  hasVariants: boolean
  displayPrice: number
  pack?: SoldPack
  mrp: number | null
  mrpDiscount: number
  priorPrice?: ShownPrior | null
  effectiveStock: number
  primaryImage: { image_url: string; thumbnail_url?: string } | null
  brandName: string | null
  categoryName: string | null
  discountPct: number
  extraDeliveryDays: number
  handlingDays: number
  isDigital?: boolean
  ribbon?: Ribbon | null
}

interface ApiResponse {
  products: CardProps[]
  source?: string
  curated?: boolean
  fallback?: boolean
}

export default function FeaturedForYou({
  variant = 'visitor',
  href = '/products',
  compact = false,
  limit,
  title,
}: { variant?: 'visitor' | 'business'; href?: string; compact?: boolean; limit?: number; title?: string | null } = {}) {
  const [products, setProducts] = useState<CardProps[]>([])
  const t = useTranslations('storefront.discovery')
  const Card = variant === 'business' ? BusinessProductCard : ProductCard

  useEffect(() => {
    fetch('/api/recommendations/for-you', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then((data: ApiResponse | null) => {
        // Only show for genuine personalised results. Logged-out visitors get a
        // best-sellers `fallback` — hide this row for them to avoid duplication.
        if (data && !data.fallback && Array.isArray(data.products)) {
          setProducts(data.products)
        }
      })
      .catch(() => {})
  }, [])

  if (products.length === 0) return null

  const shown = typeof limit === 'number' ? products.slice(0, limit) : products

  // Compact, boxed layout — matches the old "You Might Also Like" card so it
  // drops into cart/checkout without changing the surrounding page rhythm.
  if (compact) {
    return (
      <div className="ui-card mt-8 bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em]">{t('featuredForYou.eyebrow')}</p>
            <h3 className="ui-heading text-lg font-bold text-foreground">{title || t('featuredForYou.title')}</h3>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {shown.map(p => (
            <Card key={p.id} {...p} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <section className="py-12 md:py-16">
      <div className="container mx-auto px-4">
        <div className="flex items-end justify-between mb-7">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1">{t('featuredForYou.eyebrow')}</p>
            <h2 className="ui-heading text-2xl md:text-3xl font-black text-foreground tracking-tight">{title || t('featuredForYou.title')}</h2>
          </div>
          <Link
            href={href}
            className="hidden sm:flex items-center gap-1 text-sm text-accent-500 hover:text-accent-400 font-semibold shrink-0 transition-colors"
          >
            {t('exploreMore')}
            <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {shown.map(p => (
            <Card key={p.id} {...p} />
          ))}
        </div>
      </div>
    </section>
  )
}
