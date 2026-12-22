'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import ProductCard from '@/components/visitor/ProductCard'
import SectionCarousel from '@/components/visitor/SectionCarousel'

type CardProps = ComponentProps<typeof ProductCard>

export default function BuyAgainRow() {
  const t = useTranslations('account')
  const [products, setProducts] = useState<CardProps[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/account/buy-again', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { products: [] }))
      .then(data => {
        if (!cancelled) setProducts(Array.isArray(data.products) ? data.products : [])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (products.length === 0) return null

  return (
    <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="ui-heading text-sm font-semibold text-foreground">{t('buyAgain.title')}</h2>
        <LocaleLink
          href="/account/orders"
          className="relative hit-44 shrink-0 text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 font-medium"
        >
          {t('buyAgain.pastOrders')}
        </LocaleLink>
      </div>
      <SectionCarousel ariaLabel={t('buyAgain.title')}>
        {products.map(p => (
          <ProductCard key={p.id} {...p} />
        ))}
      </SectionCarousel>
    </div>
  )
}
