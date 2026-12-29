'use client'

import { useState, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useCardPrice } from '@/components/visitor/PackNote'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import Link from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import Popover from '@/components/ui/Popover'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { pickUnitPrice } from '@/lib/catalog/pricing'

interface Product {
  id: string
  name: string
  slug: string
  base_price: number
  price_ex_gst: number | null
  has_variants: boolean
  variant_min_price: number | null
  pack?: SoldPack
  product_images: Array<{ image_url: string; thumbnail_url: string; is_primary: boolean }>
}

interface Category {
  id: string
  name: string
  slug: string
}

interface Brand extends Category {
  logo_url: string | null
}

function Highlight({ text, query }: { text: string; query: string }) {
  const trimmed = query.trim()
  if (!trimmed) return <>{text}</>
  const idx = text.toLowerCase().indexOf(trimmed.toLowerCase())
  if (idx === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-accent-100 dark:bg-accent-900/40 text-accent-700 dark:text-accent-300 rounded-sm not-italic font-semibold">
        {text.slice(idx, idx + trimmed.length)}
      </mark>
      {text.slice(idx + trimmed.length)}
    </>
  )
}

export default function ProductsSearch({
  defaultValue,
  portalHeader,
  basePath = '/products',
}: {
  defaultValue?: string
  portalHeader?: string
  basePath?: string
}) {
  const { gstEnabled } = useStoreConfig().flags
  const [query, setQuery] = useState(defaultValue || '')
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)

  const containerRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const router = useLocaleRouter()
  const t = useTranslations('storefront.search')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const tc = useTranslations('common')

  // Keyboard order: categories, then brands, then products.
  const leadCount = categories.length + brands.length
  const totalItems = leadCount + products.length

  useEffect(() => {
    setActiveIdx(-1)
    if (query.trim().length < 2) {
      setProducts([])
      setCategories([])
      setBrands([])
      setOpen(false)
      return
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort()
      abortRef.current = new AbortController()
      setLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: abortRef.current.signal,
        })
        if (res.ok) {
          const data = await res.json()
          setProducts(data.products || [])
          setCategories(data.categories || [])
          setBrands(data.brands || [])
          setOpen(true)
        }
      } catch (err: unknown) {
        if ((err as { name?: string }).name !== 'AbortError') {
          setProducts([])
          setCategories([])
          setBrands([])
        }
      } finally {
        setLoading(false)
      }
    }, 200)

    return () => clearTimeout(timer)
  }, [query])

  function saveSearchHistory(term: string) {
    const cleaned = term.trim()
    if (!cleaned) return
    fetch('/api/user/search-history', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(portalHeader ? { 'X-Auth-Portal': portalHeader } : {}) },
      body: JSON.stringify({ query: cleaned }),
    }).catch(() => {})
  }

  function navigate(href: string, saveQuery?: string) {
    if (saveQuery) saveSearchHistory(saveQuery)
    setOpen(false)
    router.push(href)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      setOpen(false)
      return
    }
    if (!open) {
      if (e.key === 'Enter') {
        e.preventDefault()
        if (query.trim()) navigate(basePath + `?search=${encodeURIComponent(query.trim())}`, query.trim())
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx(i => Math.min(i + 1, totalItems - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx(i => Math.max(i - 1, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (activeIdx >= 0) {
        if (activeIdx < categories.length) {
          navigate(basePath + `?category=${categories[activeIdx].slug}`, query.trim())
        } else if (activeIdx < leadCount) {
          navigate(basePath + `?brand=${brands[activeIdx - categories.length].slug}`, query.trim())
        } else {
          navigate(basePath + `/${products[activeIdx - leadCount].slug}`, query.trim())
        }
      } else if (query.trim()) {
        navigate(basePath + `?search=${encodeURIComponent(query.trim())}`, query.trim())
      }
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (query.trim()) navigate(basePath + `?search=${encodeURIComponent(query.trim())}`, query.trim())
  }

  const hasResults = totalItems > 0

  return (
    <div ref={containerRef} className="relative">
      <form onSubmit={handleSubmit}>
        <div className="relative">
          <input
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              if (query.trim().length >= 2 && hasResults) setOpen(true)
            }}
            placeholder={t('placeholder')}
            autoComplete="off"
            className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent [&::-webkit-search-cancel-button]:appearance-none"
          />
          {loading && (
            <div className="absolute end-3 top-1/2 -translate-y-1/2">
              <div className="w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
        </div>
        <button
          type="submit"
          className="ui-btn mt-2 w-full bg-accent-500 hover:bg-accent-600 text-white px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-lg font-medium transition-colors"
        >
          {tc('actions.search')}
        </button>
      </form>

      <Popover open={open} anchor={containerRef} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)} className="ui-raised bg-surface-elevated rounded-xl shadow-xl border border-border-default overflow-hidden">
          <div className="max-h-72 overflow-y-auto" role="listbox">
            {hasResults ? (
              <div className="py-1">
                {categories.length > 0 && (
                  <>
                    <p className="ui-heading px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                      {t('categories')}
                    </p>
                    {categories.map((cat, idx) => (
                      <Link
                        key={cat.id}
                        href={basePath + `?category=${cat.slug}`}
                        onClick={() => navigate(basePath + `?category=${cat.slug}`, query.trim())}
                        className={`flex items-center gap-2 px-3 py-2 max-md:min-h-control transition-colors text-sm ${activeIdx === idx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                      >
                        <span className="flex-shrink-0 w-6 h-6 rounded bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center">
                          <svg
                            className="w-3 h-3 text-accent-600 dark:text-accent-400"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor" aria-hidden="true">
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                            />
                          </svg>
                        </span>
                        <span className="text-foreground">
                          <Highlight text={cat.name} query={query} />
                        </span>
                      </Link>
                    ))}
                  </>
                )}

                {brands.length > 0 && (
                  <>
                    <p className="ui-heading px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                      {t('brands')}
                    </p>
                    {brands.map((brand, idx) => (
                      <Link
                        key={brand.id}
                        href={basePath + `?brand=${brand.slug}`}
                        onClick={() => navigate(basePath + `?brand=${brand.slug}`, query.trim())}
                        className={`flex items-center gap-2 px-3 py-2 max-md:min-h-control transition-colors text-sm ${activeIdx === categories.length + idx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                      >
                        <span className="flex-shrink-0 w-6 h-6 rounded bg-surface-secondary border border-border-default overflow-hidden flex items-center justify-center text-[11px] font-semibold text-foreground-secondary">
                          {brand.logo_url ? (
                            <img src={brand.logo_url} alt="" className="w-full h-full object-contain p-0.5" />
                          ) : (
                            brand.name.charAt(0).toUpperCase()
                          )}
                        </span>
                        <span className="text-foreground">
                          <Highlight text={brand.name} query={query} />
                        </span>
                      </Link>
                    ))}
                  </>
                )}

                {products.length > 0 && (
                  <>
                    <p className="ui-heading px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                      {t('products')}
                    </p>
                    {products.map((product, idx) => {
                      const itemIdx = leadCount + idx
                      const primaryImage =
                        product.product_images?.find(img => img.is_primary) || product.product_images?.[0]
                      const displayPrice =
                        product.has_variants && product.variant_min_price
                          ? product.variant_min_price
                          : pickUnitPrice({ inclusive: product.base_price, exGst: product.price_ex_gst }, gstEnabled)

                      return (
                        <Link
                          key={product.id}
                          href={basePath + `/${product.slug}`}
                          onClick={() => navigate(basePath + `/${product.slug}`, query.trim())}
                          className={`flex items-center gap-2.5 px-3 py-2 max-md:min-h-control transition-colors ${activeIdx === itemIdx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                        >
                          <div className="w-9 h-9 bg-surface-secondary rounded flex-shrink-0 overflow-hidden border border-border-default">
                            {primaryImage ? (
                              <img
                                src={primaryImage.thumbnail_url || primaryImage.image_url}
                                alt={product.name}
                                className="w-full h-full object-contain p-0.5"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <svg
                                  className="w-4 h-4 text-foreground-muted"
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
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              <Highlight text={product.name} query={query} />
                            </p>
                            <p className="text-xs text-accent-600 dark:text-accent-400 font-semibold">
                              {cardPrice(prices.money(Number(displayPrice)), { hasVariants: product.has_variants, pack: product.pack })}
                            </p>
                          </div>
                        </Link>
                      )
                    })}
                  </>
                )}

                <div className="border-t border-border-default p-2.5">
                  <Link
                    href={basePath + `?search=${encodeURIComponent(query)}`}
                    onClick={() => navigate(basePath + `?search=${encodeURIComponent(query)}`, query.trim())}
                    className="flex items-center justify-center gap-1.5 text-sm text-accent-600 dark:text-accent-400 hover:text-accent-700 dark:hover:text-accent-300 font-medium"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                      />
                    </svg>
                    {t('seeAll', { query })}
                  </Link>
                </div>
              </div>
            ) : query.trim().length >= 2 ? (
              <div className="py-6 text-center text-foreground-muted text-sm">{t('noResults', { query })}</div>
            ) : null}
          </div>
      </Popover>
    </div>
  )
}
