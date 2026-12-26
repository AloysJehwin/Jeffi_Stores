'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import ProductCard from '@/components/visitor/ProductCard'
import type { CardProps } from '@/lib/catalog/product-card-props'
import { arrowStep } from '@/lib/shared/reading-direction'

export interface CategoryTabData {
  id: string
  name: string
  slug: string
  products: CardProps[]
}

interface CategoryTabsProps {
  tabs: CategoryTabData[]
  eyebrow?: string | null
  title?: string | null
  portal?: 'storefront' | 'business'
}

export default function CategoryTabs({ tabs, eyebrow, title, portal }: CategoryTabsProps) {
  const t = useTranslations('storefront.home.categoryTabs')
  const heading = title ?? t('title')
  const [active, setActive] = useState(0)
  const current = tabs[Math.min(active, tabs.length - 1)]
  // Per instance: a listing page can show the same section more than once.
  const uid = useId()
  const tabId = (id: string) => `category-tab-${uid}-${id}`
  const panelId = (id: string) => `category-panel-${uid}-${id}`

  function onKeyDown(e: React.KeyboardEvent) {
    const d = arrowStep(e.key, e.currentTarget)
    if (!d) return
    e.preventDefault()
    const next = (active + d + tabs.length) % tabs.length
    setActive(next)
    document.getElementById(tabId(tabs[next].id))?.focus()
  }

  return (
    <section className="py-12 md:py-16 bg-surface">
      <div className="container mx-auto px-4">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 mb-6">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1">
              {eyebrow ?? t('eyebrow')}
            </p>
            <h2 className="ui-heading text-2xl md:text-4xl font-black text-foreground tracking-tight">{heading}</h2>
          </div>
          <div
            role="tablist"
            aria-label={heading}
            onKeyDown={onKeyDown}
            className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1"
          >
            {tabs.map((tab, i) => {
              const selected = tab.id === current.id
              return (
                <button
                  key={tab.id}
                  id={tabId(tab.id)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={panelId(tab.id)}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setActive(i)}
                  className={`ui-btn shrink-0 min-h-11 px-4 py-2 rounded-full text-sm font-semibold border transition-colors ${
                    selected
                      ? 'bg-accent-500 border-accent-500 text-white'
                      : 'bg-surface-elevated border-border-default text-foreground hover:border-accent-400'
                  }`}
                >
                  {tab.name}
                </button>
              )
            })}
          </div>
        </div>

        <div id={panelId(current.id)} role="tabpanel" aria-labelledby={tabId(current.id)}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
            {current.products.map(p => (
              <ProductCard key={p.id} {...p} portal={portal} />
            ))}
          </div>
          <div className="text-center mt-7">
            <Link
              href={`/products?category=${encodeURIComponent(current.slug)}`}
              className="inline-flex min-h-11 -my-3 items-center gap-1 text-sm text-accent-500 hover:text-accent-400 font-semibold"
            >
              {t('viewAll', { name: current.name })}
              <svg
                className="w-4 h-4 rtl:-scale-x-100"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
