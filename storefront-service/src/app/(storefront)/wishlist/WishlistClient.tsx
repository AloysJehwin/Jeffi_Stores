'use client'

import { useState, useEffect, useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ShoppingCart, X } from 'lucide-react'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Link from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useAuth } from '@/contexts/AuthContext'
import { useWishlist } from '@/contexts/WishlistContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { rowPrior } from '@/lib/catalog/prior-price-shared'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import { AccountNavBar } from '@/components/visitor/AccountSidebar'
import AccountMobileHeader, { AccountMobileTabBar } from '@/components/visitor/AccountMobileHeader'
import { AccountSearchProvider } from '@/contexts/AccountSearchContext'
import FeaturedProducts from '@/components/visitor/FeaturedProducts'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { wishlistBadges } from '@/components/visitor/account/wishlist-badges'
import { useAddedAmount } from '@/components/visitor/useAddedAmount'
import PackNote, { useCardPrice } from '@/components/visitor/PackNote'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import { startBuyNow } from '@/lib/client/buy-now'
import { WishlistSkeleton } from '@/components/visitor/skeletons/account'
import type { CardNodes } from '@/components/visitor/site/code/parts/utility/cards'
import { TaxNote } from '@/components/shared/CheckoutTax'

/** On an AI-designed wishlist: the server action that draws the saved products as the site's product cards. */
type Cards = (ids: string[]) => Promise<CardNodes>

interface WishlistItem {
  id: string
  product_id: string
  snapshot_price: number | string | null
  current_price: number | string | null
  snapshot_in_stock: boolean | null
  inventory_in_stock: boolean | null
  products: {
    id: string
    name: string
    slug: string
    base_price: number
    price_ex_gst: number | null
    mrp: number | null
    has_variants: boolean
    is_digital?: boolean
    stock_status: string
    variant_stock_total: number
    variant_min_price: number | null
    pack?: SoldPack
    variant_min_mrp: number | null
    prior_price?: unknown
    product_images: Array<{
      thumbnail_url: string
      is_primary: boolean
    }>
    fragile: boolean | null
    hazardous: boolean | null
    flammable: boolean | null
  }
}

export default function WishlistPage({ cards }: { cards?: Cards }) {
  return (
    <AccountSearchProvider>
      <WishlistInner cards={cards} />
    </AccountSearchProvider>
  )
}

function WishlistInner({ cards }: { cards?: Cards }) {
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const { addToCart } = useCart()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const { user } = useAuth()
  const { remove: removeFromWishlist, has: saved, ready: savedReady } = useWishlist()
  const router = useLocaleRouter()
  const t = useTranslations('storefront')
  const tc = useTranslations('common')
  const { gstEnabled } = useStoreConfig().flags
  // Abroad we don't know whether a store's prices include tax, so no tax note there.
  const india = useStoreConfig().region?.isIndia !== false
  const f = useStoreFormatters()
  const addedAmount = useAddedAmount()
  const cardPrice = useCardPrice()
  const [addingToCart, setAddingToCart] = useState<Set<string>>(new Set())
  const [filterStock, setFilterStock] = useState<'all' | 'in' | 'out'>('all')
  // An AI-designed wishlist shows the products as the site's product cards, drawn on the server by product id.
  const [cardNodes, setCardNodes] = useState<{ styles: ReactNode; nodes: Record<string, ReactNode | null> } | null>(null)
  const [cardsFailed, setCardsFailed] = useState(false)
  const cardMode = !!cards && !cardsFailed

  const filteredItems = useMemo(() => {
    if (filterStock === 'all') return wishlistItems
    return wishlistItems.filter(i => {
      const inStock = i.products.has_variants
        ? Number(i.products.variant_stock_total) > 0
        : i.products.stock_status !== 'Out of Stock'
      return filterStock === 'in' ? inStock : !inStock
    })
  }, [wishlistItems, filterStock])

  const fetchWishlist = async () => {
    try {
      const response = await fetch('/api/wishlist')
      if (response.ok) {
        const data = await response.json()
        setWishlistItems(data.items || [])
      }
    } catch {
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchWishlist()
  }, [])

  useEffect(() => {
    if (!cards || cardsFailed || isLoading) return
    const missing = wishlistItems.map(i => i.product_id).filter(id => !cardNodes || !(id in cardNodes.nodes))
    if (!missing.length) {
      if (!cardNodes) setCardNodes({ styles: null, nodes: {} })
      return
    }
    let live = true
    cards(missing)
      .then(r => {
        // A product the store no longer shows gets no card: it stays out of the grid rather than being asked for again.
        if (live) setCardNodes(c => ({ styles: c?.styles ?? r.styles, nodes: { ...c?.nodes, ...Object.fromEntries(missing.map(id => [id, r.nodes[id] ?? null])) } }))
      })
      .catch(() => {
        if (live) setCardsFailed(true)
      })
    return () => {
      live = false
    }
  }, [cards, cardsFailed, isLoading, wishlistItems, cardNodes])

  // The price on the card: the cheapest option's, else the product's own, both following the GST flag.
  const priceOf = (p: WishlistItem['products']) =>
    p.has_variants && p.variant_min_price
      ? Number(p.variant_min_price)
      : pickUnitPrice({ inclusive: p.base_price, exGst: p.price_ex_gst }, gstEnabled)

  // Rule 4(13) prior price on the shown price's basis.
  const priorOf = (p: WishlistItem['products']) => rowPrior(p, gstEnabled, priceOf(p))

  // The line under a card: what changed since the product was saved, worked out as the built-in tiles do.
  const badgesOf = (item: WishlistItem) => {
    const p = item.products
    const inStock = !!p.is_digital || (p.has_variants ? Number(p.variant_stock_total) > 0 : p.stock_status !== 'Out of Stock')
    return wishlistBadges({
      shownPrice: priceOf(p),
      shownInStock: inStock,
      currentPrice: item.current_price,
      inventoryInStock: item.inventory_in_stock,
      snapshotPrice: item.snapshot_price,
      snapshotInStock: item.snapshot_in_stock,
    })
  }

  const handleRemove = async (productId: string) => {
    const ok = await confirm({
      title: t('wishlist.removeTitle'),
      message: t('wishlist.removeMessage'),
      confirmLabel: tc('actions.remove'),
      cancelLabel: tc('actions.cancel'),
      variant: 'danger',
    })
    if (!ok) return
    if (await removeFromWishlist(productId)) {
      setWishlistItems(prev => prev.filter(item => item.product_id !== productId))
      showToast(t('wishlist.removed'), 'success')
    } else {
      showToast(t('wishlist.removeFailed'), 'error')
    }
  }

  // Digital products never enter the cart.
  const handleBuyNow = async (productId: string) => {
    setAddingToCart(prev => new Set(prev).add(productId))
    const r = await startBuyNow({ productId, qty: 1 })
    if (r.ok) {
      router.push(r.href)
      return
    }
    showToast(r.error, 'error')
    setAddingToCart(prev => {
      const next = new Set(prev)
      next.delete(productId)
      return next
    })
  }

  const handleAddToCart = async (productId: string) => {
    setAddingToCart(prev => new Set(prev).add(productId))
    try {
      const amount = addedAmount(await addToCart(productId, 1))
      const packs = amount && t('card.quickAdd.addedAmount', { amount })
      // Moving it to the cart takes it off the wishlist, the way a "move to cart" should.
      if (await removeFromWishlist(productId)) {
        setWishlistItems(prev => prev.filter(item => item.product_id !== productId))
        showToast(packs || t('wishlist.movedToCart'), 'success')
      } else {
        showToast(packs || t('product.actions.added'), 'success')
      }
    } catch (error: any) {
      showToast(error.message || t('product.actions.addFailed'), 'error')
    } finally {
      setAddingToCart(prev => {
        const newSet = new Set(prev)
        newSet.delete(productId)
        return newSet
      })
    }
  }

  if (isLoading || (cardMode && wishlistItems.length > 0 && !cardNodes)) return <WishlistSkeleton />

  // A card's own heart can unsave its product: once the saved list is known, those leave the grid.
  const kept = cardMode && savedReady ? wishlistItems.filter(i => saved(i.product_id)) : wishlistItems
  const visible = kept === wishlistItems ? filteredItems : filteredItems.filter(i => saved(i.product_id))

  if (kept.length === 0) {
    return (
      <div className="bg-surface min-h-screen">
        <div className="hidden lg:block">
          <AccountNavBar />
        </div>
        {cardMode ? <AccountMobileTabBar /> : <AccountMobileHeader />}
        <div className="container mx-auto px-4 py-4 sm:py-6">
          <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-6 sm:p-12 text-center">
            <svg
              className="w-16 h-16 text-foreground-muted mx-auto mb-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
              />
            </svg>
            <h3 className="ui-heading text-xl font-semibold text-foreground mb-2">{t('wishlist.emptyTitle')}</h3>
            <p className="text-foreground-secondary mb-6">{t('wishlist.emptyMessage')}</p>
            <Link
              href="/products"
              className="ui-btn inline-block bg-accent-500 hover:bg-accent-600 text-white px-8 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors"
            >
              {t('listing.browseProducts')}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="bg-surface min-h-screen">
      <div className="hidden lg:block">
        <AccountNavBar />
      </div>
      {/* Under an AI design's heading, phones get the compact account menu rather than a second header. */}
      {cardMode ? <AccountMobileTabBar /> : <AccountMobileHeader />}
      <div className="container mx-auto px-4 py-4 sm:py-6">
        {/* Stock filter */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-1.5 mb-4">
          {(
            [
              ['all', t('wishlist.filterAll')],
              ['in', t('product.stock.inStock')],
              ['out', t('product.stock.outOfStock')],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilterStock(val)}
              aria-pressed={filterStock === val}
              className={`ui-btn inline-flex items-center min-h-control md:min-h-0 px-4 sm:px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                filterStock === val
                  ? 'bg-accent-500 text-white'
                  : 'bg-surface-elevated border border-border-default text-foreground-secondary hover:bg-surface-secondary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {cardMode && cardNodes ? (
          <>
            {cardNodes.styles}
            <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
              {visible.map(item => {
                const node = cardNodes.nodes[item.product_id]
                if (!node) return null
                const badges = badgesOf(item)
                // The site card shows the prior with its struck MRP; a price drop alone needs it here.
                const listed = Number(item.products.mrp ?? item.products.variant_min_mrp ?? 0)
                const onSale = listed > Number(item.products.has_variants && item.products.variant_min_price ? item.products.variant_min_price : item.products.base_price)
                return (
                  <div key={item.id} className="flex flex-col gap-2">
                    {node}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                      <div className="flex flex-wrap gap-1">
                        {badges.backInStock && <span className="ui-badge rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white">{t('wishlist.backInStock')}</span>}
                        {badges.priceDrop && (
                          <span className="ui-badge rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">{t('wishlist.priceDropped', { percent: badges.priceDrop.pct })}</span>
                        )}
                        {badges.priceDrop && !onSale && <PriorPriceNote compact prior={priorOf(item.products)} className="basis-full" />}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemove(item.product_id)}
                        aria-label={t('wishlist.removeNamed', { name: item.products.name })}
                        className="ui-btn inline-flex min-h-control md:min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-foreground-secondary transition-colors hover:text-red-600 dark:hover:text-red-400"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        {tc('actions.remove')}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map(item => {
            const primaryImage =
              item.products.product_images?.find(img => img.is_primary) || item.products.product_images?.[0]
            const hasVariants = item.products.has_variants
            const price = priceOf(item.products)
            const effectiveStock = hasVariants
              ? Number(item.products.variant_stock_total)
              : item.products.stock_status !== 'Out of Stock'
                ? 1
                : 0
            const isDigital = !!item.products.is_digital
            const isInStock = isDigital || effectiveStock > 0
            const mrp = item.products.mrp
              ? Number(item.products.mrp)
              : item.products.variant_min_mrp
                ? Number(item.products.variant_min_mrp)
                : null
            const inclPrice =
              hasVariants && item.products.variant_min_price
                ? Number(item.products.variant_min_price)
                : Number(item.products.base_price)
            const mrpDiscount = mrp && mrp > inclPrice ? Math.round(((mrp - inclPrice) / mrp) * 100) : 0
            const isAddingToCart = addingToCart.has(item.product_id)
            const badges = wishlistBadges({
              shownPrice: price,
              shownInStock: isInStock,
              currentPrice: item.current_price,
              inventoryInStock: item.inventory_in_stock,
              snapshotPrice: item.snapshot_price,
              snapshotInStock: item.snapshot_in_stock,
            })

            return (
              <div
                key={item.id}
                className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden hover:shadow-lg transition-shadow group"
              >
                {/* Product Image */}
                <Link
                  href={`/products/${item.products.slug}`}
                  className="block relative aspect-[5/3] border-b border-border-default overflow-hidden mx-3 mt-3 rounded-lg"
                >
                  {primaryImage ? (
                    <>
                      <img
                        src={primaryImage.thumbnail_url}
                        alt=""
                        aria-hidden="true"
                        className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-60"
                      />
                      <img
                        src={primaryImage.thumbnail_url}
                        alt={item.products.name}
                        className="relative w-full h-full object-contain"
                      />
                    </>
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <svg
                        className="w-20 h-20 text-foreground-muted"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1}
                          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                    </div>
                  )}

                  {mrpDiscount > 0 && (
                    <div className="ui-badge absolute top-3 end-3 bg-accent-500 text-white px-2 py-1 rounded-full text-xs font-semibold">
                      {t('product.price.off', { percent: mrpDiscount })}
                    </div>
                  )}
                  {(badges.backInStock || badges.priceDrop) && (
                    <div className="absolute top-3 start-3 flex flex-col items-start gap-1">
                      {badges.backInStock && (
                        <span className="ui-badge bg-emerald-600 text-white px-2 py-1 rounded-full text-xs font-semibold">
                          {t('wishlist.backInStock')}
                        </span>
                      )}
                      {badges.priceDrop && (
                        <span className="ui-badge bg-rose-600 text-white px-2 py-1 rounded-full text-xs font-semibold">
                          {t('wishlist.priceDropped', { percent: badges.priceDrop.pct })}
                        </span>
                      )}
                    </div>
                  )}
                </Link>

                {/* Product Info */}
                <div className="p-4 flex flex-col">
                  {/* Remove Button */}
                  <button
                    type="button"
                    onClick={() => handleRemove(item.product_id)}
                    className="relative hit-44 self-end mb-1 p-1.5 rounded-full hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
                    aria-label={t('wishlist.removeNamed', { name: item.products.name })}
                  >
                    <X className="w-4 h-4 text-red-500 dark:text-red-400" aria-hidden="true" />
                  </button>

                  <Link
                    href={`/products/${item.products.slug}`}
                    className="font-semibold text-base text-foreground group-hover:text-accent-600 transition-colors line-clamp-2 min-h-[3rem] mb-2"
                  >
                    {item.products.name}
                  </Link>
                  <ProductWarningBadges
                    fragile={item.products?.fragile}
                    hazardous={item.products?.hazardous}
                    flammable={item.products?.flammable}
                    size="xs"
                  />

                  <div className="mt-auto">
                    <div className="flex items-baseline gap-2 mb-1">
                      <span className="text-xl font-bold text-primary-600 dark:text-primary-400">
                        {cardPrice(f.money(price), { hasVariants, pack: item.products.pack })}
                      </span>
                      {mrp && mrp > price && (
                        <span className="text-sm text-foreground-muted line-through">
                          {f.money(mrp)}
                        </span>
                      )}
                    </div>
                    <PackNote pack={item.products.pack} className="mb-1" />
                    {badges.priceDrop && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-medium mb-1">
                        {t.rich('wishlist.was', {
                          price: f.money(badges.priceDrop.was),
                          s: chunks => <span className="line-through">{chunks}</span>,
                        })}
                      </p>
                    )}
                    {((mrp && mrp > price) || mrpDiscount > 0 || badges.priceDrop) && <PriorPriceNote prior={priorOf(item.products)} className="mb-1" />}
                    {india && <p className="text-[11px] text-foreground-muted mb-3">{t('product.price.inclTaxes')}</p>}
                    <TaxNote digital={isDigital} className="text-[11px] text-foreground-muted mb-3" />

                    <div className="flex items-center justify-between mb-3">
                      <span className={`text-xs font-medium ${isInStock ? 'text-green-600' : 'text-red-600'}`}>
                        {isInStock ? t('product.stock.inStock') : t('product.stock.outOfStock')}
                      </span>
                    </div>

                    <button
                      onClick={() =>
                        hasVariants
                          ? router.push(`/products/${item.products.slug}`)
                          : isDigital
                            ? handleBuyNow(item.product_id)
                            : handleAddToCart(item.product_id)
                      }
                      disabled={!isInStock || isAddingToCart}
                      className="ui-btn w-full min-h-control md:min-h-0 bg-accent-500 hover:bg-accent-600 text-white px-4 py-2 rounded-lg font-semibold transition-colors disabled:bg-border-default disabled:text-foreground-muted disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm"
                    >
                      {isAddingToCart ? (
                        <>
                          <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full"></div>
                          {isDigital ? t('product.actions.processing') : t('product.actions.adding')}
                        </>
                      ) : hasVariants ? (
                        t('product.actions.chooseOptions')
                      ) : (
                        <>
                          <ShoppingCart className="w-4 h-4" aria-hidden="true" />
                          {isDigital ? t('product.actions.buyNow') : t('product.actions.addToCart')}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        )}
        {/* The AI design shows its own products around the cards. */}
        {!cardMode && <FeaturedProducts />}
      </div>
    </div>
  )
}
