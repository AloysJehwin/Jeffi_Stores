'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useCardPrice } from '@/components/visitor/PackNote'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import Link from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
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

interface SearchBarProps {
  isOpen: boolean
  onOpen: () => void
  onClose: () => void
  basePath?: string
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

export default function SearchBar({ isOpen, onOpen, onClose, basePath = '/products' }: SearchBarProps) {
  const { gstEnabled } = useStoreConfig().flags
  const [query, setQuery] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const [searchHistory, setSearchHistory] = useState<string[]>([])

  const overlayRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const typedQueryRef = useRef('')
  const skipFetchRef = useRef(false)
  const router = useLocaleRouter()
  const t = useTranslations('storefront.search')
  const prices = useShopperPrices()
  const cardPrice = useCardPrice()
  const tc = useTranslations('common')

  // Keyboard order: categories, then brands, then products.
  const leadCount = categories.length + brands.length
  const totalItems = leadCount + products.length

  const close = useCallback(() => {
    onClose()
    setQuery('')
    setProducts([])
    setCategories([])
    setBrands([])
    setActiveIdx(-1)
  }, [onClose])

  useEffect(() => {
    if (isOpen) {
      fetch('/api/user/search-history', { credentials: 'include' })
        .then(r => (r.ok ? r.json() : { history: [] }))
        .then(data => setSearchHistory(Array.isArray(data.history) ? data.history : []))
        .catch(() => setSearchHistory([]))
    }
  }, [isOpen])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (overlayRef.current && !overlayRef.current.contains(e.target as Node)) {
        close()
      }
    }
    if (isOpen) document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [isOpen, close])

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus({ preventScroll: true })
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = ''
      }
    }
  }, [isOpen])

  useEffect(() => {
    if (skipFetchRef.current) {
      skipFetchRef.current = false
      return
    }
    typedQueryRef.current = query
    setActiveIdx(-1)
    if (query.trim().length < 2) {
      setProducts([])
      setCategories([])
      setBrands([])
      return
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort()
      abortRef.current = new AbortController()
      setIsLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
          signal: abortRef.current.signal,
        })
        if (res.ok) {
          const data = await res.json()
          setProducts(data.products || [])
          setCategories(data.categories || [])
          setBrands(data.brands || [])
        }
      } catch (err: unknown) {
        if ((err as { name?: string }).name !== 'AbortError') {
          setProducts([])
          setCategories([])
          setBrands([])
        }
      } finally {
        setIsLoading(false)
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: cleaned }),
    }).catch(() => {})
    setSearchHistory(prev => {
      const deduped = [cleaned, ...prev.filter(q => q.toLowerCase() !== cleaned.toLowerCase())]
      return deduped.slice(0, 5)
    })
  }

  function clearHistory() {
    fetch('/api/user/search-history', { method: 'DELETE', credentials: 'include' }).catch(() => {})
    setSearchHistory([])
  }

  function previewItem(idx: number) {
    skipFetchRef.current = true
    if (idx < 0) {
      setQuery(typedQueryRef.current)
    } else {
      const catCount = categories.length
      const name =
        idx < catCount
          ? categories[idx].name
          : idx < leadCount
            ? brands[idx - catCount].name
            : products[idx - leadCount].name
      setQuery(name)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen) return
    if (e.key === 'Escape') {
      skipFetchRef.current = true
      setQuery(typedQueryRef.current)
      close()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx(i => {
        const next = Math.min(i + 1, totalItems - 1)
        previewItem(next)
        return next
      })
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx(i => {
        const next = Math.max(i - 1, -1)
        previewItem(next)
        return next
      })
    } else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault()
      const catCount = categories.length
      if (activeIdx < catCount) {
        router.push(`${basePath}?category=${categories[activeIdx].slug}`)
      } else if (activeIdx < leadCount) {
        router.push(`${basePath}?brand=${brands[activeIdx - catCount].slug}`)
      } else {
        router.push(`${basePath}/${products[activeIdx - leadCount].slug}`)
      }
      close()
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (query.trim()) {
      saveSearchHistory(query.trim())
      router.push(`${basePath}?search=${encodeURIComponent(query)}`)
      close()
    }
  }

  const hasResults = totalItems > 0
  const showHistoryPanel = isOpen && query.trim().length === 0 && searchHistory.length > 0
  const showResultsPanel = isOpen && !showHistoryPanel && (query.trim().length >= 2 || isLoading)

  return (
    <>
      {/* Trigger icon — hidden when search is open */}
      <button
        type="button"
        onClick={() => {
          // Focus inside the tap itself: iOS only raises the keyboard for a focus made in the user gesture.
          inputRef.current?.focus({ preventScroll: true })
          onOpen()
        }}
        className={`p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-colors ${isOpen ? 'invisible pointer-events-none' : ''}`}
        aria-label={tc('actions.search')}
      >
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
          />
        </svg>
      </button>

      {/* Backdrop with blur — full viewport behind the header */}
      <div
        className={`fixed inset-0 z-30 transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{
          backdropFilter: 'blur(6px)',
          WebkitBackdropFilter: 'blur(6px)',
          backgroundColor: 'rgba(15, 23, 42, 0.35)',
        }}
        aria-hidden="true"
        onClick={close}
      />

      {/* Overlay: centered search input — absolutely positioned within the header */}
      <div
        ref={overlayRef}
        {...(isOpen ? {} : ({ inert: true } as object))}
        className={`absolute left-1/2 -translate-x-1/2 top-3 sm:top-3 lg:top-5 z-40 w-[min(640px,calc(100vw-2rem))] transition-all duration-300 ease-out ${
          isOpen ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'
        }`}
      >
        <form onSubmit={handleSubmit} role="search">
          <div className="relative">
            <svg
              className="absolute start-4 top-1/2 -translate-y-1/2 w-5 h-5 text-foreground-muted"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor" aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              ref={inputRef}
              type="search"
              enterKeyHint="search"
              aria-label={t('inputLabel')}
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t('placeholderAll')}
              autoComplete="off"
              tabIndex={isOpen ? 0 : -1}
              className="ui-input w-full ps-11 pe-28 sm:pe-24 py-3 max-md:h-control rounded-full border border-border-secondary bg-surface-elevated text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 text-base sm:text-sm shadow-lg [&::-webkit-search-cancel-button]:appearance-none"
            />
            <div className="absolute end-1 sm:end-2 top-1/2 -translate-y-1/2 flex items-center gap-0 sm:gap-1">
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setProducts([])
                    setCategories([])
                    setBrands([])
                    inputRef.current?.focus()
                  }}
                  className="ui-btn p-1.5 min-w-control min-h-control md:min-w-0 md:min-h-0 flex items-center justify-center rounded-full text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors"
                  aria-label={t('clearText')}
                  title={tc('actions.clear')}
                >
                  <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="ui-btn p-1.5 min-w-control min-h-control md:min-w-0 md:min-h-0 flex items-center justify-center rounded-full text-foreground-secondary hover:text-foreground hover:bg-surface-secondary transition-colors"
                aria-label={t('close')}
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </form>

        {showHistoryPanel && (
          <div className="ui-raised mt-3 w-full bg-surface-elevated rounded-2xl shadow-xl border border-border-default overflow-hidden">
            <div className="px-4 pt-3 pb-1 flex items-center justify-between">
              <p className="ui-heading text-xs font-semibold uppercase tracking-wider text-foreground-muted">{t('recent')}</p>
              <button
                type="button"
                onClick={clearHistory}
                className="relative hit-44 text-xs text-foreground-muted hover:text-foreground transition-colors"
              >
                {tc('actions.clear')}
              </button>
            </div>
            <div className="py-1">
              {searchHistory.map(q => (
                <Link
                  key={q}
                  href={`${basePath}?search=${encodeURIComponent(q)}`}
                  onClick={close}
                  className="flex items-center gap-3 px-4 py-2.5 max-md:min-h-control hover:bg-surface-secondary transition-colors"
                >
                  <span className="flex-shrink-0 w-7 h-7 rounded-md bg-surface-secondary flex items-center justify-center">
                    <svg
                      className="w-3.5 h-3.5 text-foreground-muted"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor" aria-hidden="true">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </span>
                  <span className="min-w-0 truncate text-sm text-foreground">{q}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {showResultsPanel && (
          <div
            role="listbox"
            className="ui-raised mt-3 w-full bg-surface-elevated rounded-2xl shadow-xl border border-border-default overflow-hidden"
          >
            <div className="max-h-[calc(100dvh-8rem)] sm:max-h-[60vh] overflow-y-auto overscroll-contain">
              {isLoading ? (
                <div className="flex items-center justify-center gap-3 py-8 text-foreground-muted text-sm">
                  <div className="w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full animate-spin" aria-hidden="true" />
                  <span role="status">{t('searching')}</span>
                </div>
              ) : hasResults ? (
                <div className="py-1">
                  {categories.length > 0 && (
                    <>
                      <p className="ui-heading px-4 pt-2 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                        {t('categories')}
                      </p>
                      {categories.map((cat, idx) => (
                        <Link
                          key={cat.id}
                          href={`${basePath}?category=${cat.slug}`}
                          onClick={() => {
                            saveSearchHistory(typedQueryRef.current.trim())
                            close()
                          }}
                          className={`flex items-center gap-3 px-4 py-2.5 max-md:min-h-control transition-colors ${activeIdx === idx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                        >
                          <span className="flex-shrink-0 w-7 h-7 rounded-md bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center">
                            <svg
                              className="w-3.5 h-3.5 text-accent-600 dark:text-accent-400"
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
                          <span className="min-w-0 truncate text-sm text-foreground">
                            <Highlight text={cat.name} query={query} />
                          </span>
                        </Link>
                      ))}
                    </>
                  )}

                  {brands.length > 0 && (
                    <>
                      <p className="ui-heading px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                        {t('brands')}
                      </p>
                      {brands.map((brand, idx) => {
                        const itemIdx = categories.length + idx
                        return (
                          <Link
                            key={brand.id}
                            href={`${basePath}?brand=${brand.slug}`}
                            onClick={() => {
                              saveSearchHistory(typedQueryRef.current.trim())
                              close()
                            }}
                            className={`flex items-center gap-3 px-4 py-2.5 max-md:min-h-control transition-colors ${activeIdx === itemIdx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                          >
                            <span className="flex-shrink-0 w-7 h-7 rounded-md bg-surface-secondary border border-border-default overflow-hidden flex items-center justify-center text-xs font-semibold text-foreground-secondary">
                              {brand.logo_url ? (
                                <img src={brand.logo_url} alt="" className="w-full h-full object-contain p-0.5" />
                              ) : (
                                brand.name.charAt(0).toUpperCase()
                              )}
                            </span>
                            <span className="min-w-0 truncate text-sm text-foreground">
                              <Highlight text={brand.name} query={query} />
                            </span>
                          </Link>
                        )
                      })}
                    </>
                  )}

                  {products.length > 0 && (
                    <>
                      <p className="ui-heading px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider text-foreground-muted">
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
                            href={`${basePath}/${product.slug}`}
                            onClick={() => {
                              saveSearchHistory(typedQueryRef.current.trim())
                              close()
                            }}
                            className={`flex items-center gap-3 px-4 py-2.5 max-md:min-h-control transition-colors ${activeIdx === itemIdx ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                          >
                            <div className="ui-media w-10 h-10 bg-surface-secondary rounded-lg flex-shrink-0 overflow-hidden border border-border-default">
                              {primaryImage ? (
                                <img
                                  src={primaryImage.thumbnail_url || primaryImage.image_url}
                                  alt={product.name}
                                  className="w-full h-full object-contain p-0.5"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <svg
                                    className="w-5 h-5 text-foreground-muted"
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
                              <p className="text-xs text-accent-600 dark:text-accent-400 font-semibold mt-0.5">
                                {cardPrice(prices.money(Number(displayPrice)), { hasVariants: product.has_variants, pack: product.pack })}
                              </p>
                            </div>
                            <svg
                              className="w-4 h-4 text-foreground-muted flex-shrink-0 rtl:-scale-x-100"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                          </Link>
                        )
                      })}
                    </>
                  )}

                  <div className="border-t border-border-default p-3">
                    <Link
                      href={`${basePath}?search=${encodeURIComponent(query)}`}
                      onClick={() => {
                        saveSearchHistory(query.trim())
                        close()
                      }}
                      className="flex items-center justify-center gap-1.5 text-sm text-accent-600 dark:text-accent-400 hover:text-accent-700 dark:hover:text-accent-300 font-medium"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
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
                <div className="py-10 text-center text-foreground-muted">
                  <svg
                    className="w-10 h-10 mx-auto mb-3 opacity-40"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor" aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                  </svg>
                  <p className="text-sm font-medium">{t('noResults', { query })}</p>
                  <p className="text-xs mt-1 opacity-70">{t('tryDifferent')}</p>
                </div>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </>
  )
}
