'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { announcesReduction, type ShownPrior } from '@/lib/catalog/prior-price-shared'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useCartOptional } from '@/contexts/CartContext'
import { useFlyToCart } from '@/contexts/FlyToCartContext'
import { useToast } from '@/contexts/ToastContext'
import { useAddedAmount } from '@/components/visitor/useAddedAmount'
import QuickAddPicker, { QuickAddHeaderActions } from '@/components/visitor/QuickAddPicker'
import { mrpDiscountPct } from '@/lib/catalog/pricing'
import { startBuyNow } from '@/lib/client/buy-now'
import { bp } from '@/lib/shared/business-path'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import PackNote, { usePackPrice } from './PackNote'

interface QuickAddButtonProps {
  productId: string
  productName: string
  slug: string
  hasVariants: boolean
  inStock: boolean
  imageUrl?: string | null
  brandName?: string | null
  categoryName?: string | null
  displayPrice?: number
  /** The pack displayPrice is for, where only packs can be bought. */
  pack?: SoldPack | null
  mrp?: number | null
  discountPct?: number
  priorPrice?: ShownPrior | null
  // Increment to open the picker from outside (e.g. a card long-press). 0 = no external open.
  openSignal?: number
  // Digital products are Buy Now only — the popup never adds them to the cart.
  isDigital?: boolean
  portal?: 'storefront' | 'business'
  /** Extra classes on the trigger's wrapper (e.g. hide it where the card shows its own trigger). The popup still opens. */
  triggerClassName?: string
  /** A trigger of the caller's own design (a site card's button): its classes and content, in place of the round plus. */
  buttonClassName?: string
  buttonContent?: React.ReactNode
  /** The trigger's accessible name, when its own content says something else. */
  ariaLabel?: string
  /** A product with no options goes straight into the cart (one tap) instead of opening the quantity popup. */
  quick?: boolean
}

const MAX_QTY = 10
// A 28px face over the card's picture with a 44px hit area (phone-controls: keep).
const TRIGGER = 'ui-btn hit-44 relative w-7 h-7 rounded-full bg-accent-500 hover:bg-accent-600 text-white flex items-center justify-center transition-all hover:scale-110 active:scale-95 shadow-sm'
const TRIGGER_OFF = 'ui-btn hit-44 relative w-7 h-7 rounded-full bg-surface-secondary border border-border-default flex items-center justify-center text-foreground-muted opacity-60 cursor-not-allowed'

export default function QuickAddButton({
  productId,
  productName,
  slug,
  hasVariants,
  inStock,
  imageUrl,
  brandName,
  categoryName,
  displayPrice,
  pack,
  mrp,
  discountPct,
  priorPrice,
  openSignal = 0,
  isDigital = false,
  portal = 'storefront',
  triggerClassName = '',
  buttonClassName,
  buttonContent,
  ariaLabel,
  quick = false,
}: QuickAddButtonProps) {
  // No cart outside the storefront (the AI Site Studio preview): the button shows, adding says it is a preview.
  const addToCart = useCartOptional()?.addToCart
  const fly = useFlyToCart()
  const router = useLocaleRouter()
  const t = useTranslations('storefront')
  const productHref = portal === 'business' ? bp(`/business/products/${slug}`) : `/products/${slug}`
  const { showToast } = useToast()
  const addedAmount = useAddedAmount()
  const prefersReduced = useReducedMotion()

  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const least = pack ? Number(pack.min_qty) : 1
  const [qty, setQty] = useState(least)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (openSignal > 0 && inStock) setOpen(true)
  }, [openSignal, inStock])

  const stop = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const addSimple = useCallback(
    async (quantity: number) => {
      if (adding) return
      if (!addToCart) return showToast(t('card.quickAdd.preview'), 'info')
      setAdding(true)
      try {
        const amount = addedAmount(await addToCart(productId, quantity))
        fly?.flyToCart(triggerRef.current)
        const said = quantity === 1 ? t('card.quickAdd.added') : t('card.quickAdd.addedCount', { count: quantity })
        showToast(amount ? t('card.quickAdd.addedAmount', { amount }) : said, 'success')
        setOpen(false)
        setQty(least)
      } catch (err) {
        showToast(err instanceof Error && err.message ? err.message : t('card.quickAdd.addFailed'), 'error')
      } finally {
        setAdding(false)
      }
    },
    [adding, addToCart, addedAmount, fly, least, productId, showToast, t]
  )

  const buySimple = useCallback(async () => {
    if (adding) return
    setAdding(true)
    const r = await startBuyNow({ productId, qty: 1 }, portal)
    if (r.ok) {
      setOpen(false)
      router.push(r.href)
    } else {
      showToast(r.error, 'error')
      setAdding(false)
    }
  }, [adding, portal, productId, router, showToast])

  const direct = quick && !hasVariants && !isDigital
  const onButtonClick = useCallback(
    (e: React.MouseEvent) => {
      stop(e)
      if (direct) addSimple(least)
      else setOpen(v => !v)
    },
    [direct, addSimple, least]
  )

  useEffect(() => {
    if (!open) return
    // The picker renders in a portal with its own backdrop that closes on click.
    // An outside-click check would misfire for clicks inside that portal, so only Escape closes here.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    if (typeof window !== 'undefined' && window.innerWidth < 640) document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!inStock) {
    const disabledButton = (
      <button
        type="button"
        disabled
        aria-label={ariaLabel ?? t('product.bundle.outOfStock')}
        onClick={stop}
        className={buttonClassName ? `${buttonClassName} opacity-60 cursor-not-allowed` : TRIGGER_OFF}
      >
        {buttonContent ?? <PlusIcon />}
      </button>
    )
    return triggerClassName ? <div className={triggerClassName}>{disabledButton}</div> : disabledButton
  }

  const label = hasVariants
    ? t('card.quickAdd.chooseOptionsFor', { name: productName })
    : isDigital
      ? t('card.quickAdd.buyName', { name: productName })
      : t('card.quickAdd.addName', { name: productName })

  return (
    <div className={`relative ${triggerClassName}`}>
      <button
        type="button"
        ref={triggerRef}
        onClick={onButtonClick}
        aria-label={ariaLabel ?? label}
        {...(direct ? { 'aria-busy': adding, disabled: adding } : { 'aria-haspopup': 'dialog' as const, 'aria-expanded': open })}
        className={buttonClassName ?? TRIGGER}
      >
        {buttonContent ?? <PlusIcon />}
      </button>

      {open && hasVariants && (
        <QuickAddPicker
          productId={productId}
          productName={productName}
          slug={slug}
          onClose={() => setOpen(false)}
          onStop={stop}
          imageUrl={imageUrl}
          brandName={brandName}
          categoryName={categoryName}
          displayPrice={displayPrice}
          pack={pack}
          mrp={mrp}
          discountPct={discountPct}
          priorPrice={priorPrice}
          inStock={inStock}
          isDigital={isDigital}
          portal={portal}
          productHref={productHref}
        />
      )}

      {open && !hasVariants && (
        <SimpleQtyPicker
          qty={qty}
          adding={adding}
          prefersReduced={!!prefersReduced}
          productName={productName}
          imageUrl={imageUrl}
          brandName={brandName}
          categoryName={categoryName}
          displayPrice={displayPrice}
          pack={pack}
          mrp={mrp}
          discountPct={discountPct}
          priorPrice={priorPrice}
          inStock={inStock}
          isDigital={isDigital}
          productId={productId}
          slug={slug}
          productHref={productHref}
          showWishlist={portal !== 'business'}
          onQty={setQty}
          onAdd={() => (isDigital ? buySimple() : addSimple(qty))}
          onClose={() => setOpen(false)}
          onStop={stop}
        />
      )}
    </div>
  )
}

interface SimplePickerProps {
  qty: number
  adding: boolean
  prefersReduced: boolean
  productName: string
  imageUrl?: string | null
  brandName?: string | null
  categoryName?: string | null
  displayPrice?: number
  pack?: SoldPack | null
  mrp?: number | null
  discountPct?: number
  priorPrice?: ShownPrior | null
  inStock?: boolean
  isDigital: boolean
  productId: string
  slug: string
  productHref: string
  showWishlist: boolean
  onQty: (n: number) => void
  onAdd: () => void
  onClose: () => void
  onStop: (e: React.MouseEvent) => void
}

function SimpleQtyPicker({
  qty,
  adding,
  prefersReduced,
  productName,
  imageUrl,
  brandName,
  categoryName,
  displayPrice,
  pack,
  mrp,
  discountPct,
  priorPrice,
  inStock,
  isDigital,
  productId,
  slug,
  productHref,
  showWishlist,
  onQty,
  onAdd,
  onClose,
  onStop,
}: SimplePickerProps) {
  const t = useTranslations('storefront')
  const prices = useShopperPrices()
  const packPrice = usePackPrice()
  const priceText = (n: number) => prices.amount(n, amount => t('product.price.rupees', { amount }))
  // A pack goes from its least quantity in its own steps.
  const [least, step] = pack ? [Number(pack.min_qty), Number(pack.qty_step)] : [1, 1]
  const most = Math.max(MAX_QTY, least)
  const dec = (e: React.MouseEvent) => {
    onStop(e)
    onQty(Math.max(least, qty - step))
  }
  const inc = (e: React.MouseEvent) => {
    onStop(e)
    onQty(Math.min(most, qty + step))
  }

  const body = (
    <div className="flex flex-col gap-4" onClick={onStop}>
      <div className="flex items-start gap-3">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={productName}
            className="flex-shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-border-default object-contain bg-surface-secondary"
          />
        ) : (
          <div className="flex-shrink-0 w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-border-default bg-surface-secondary" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="ui-heading text-base font-bold text-foreground leading-snug line-clamp-2">{productName}</h3>
          {brandName && <p className="text-sm text-foreground-secondary truncate">{brandName}</p>}
          {categoryName && <p className="text-sm text-foreground-secondary truncate">{categoryName}</p>}
        </div>
        <QuickAddHeaderActions
          productId={productId}
          productName={productName}
          slug={slug}
          href={productHref}
          showWishlist={showWishlist}
          onClose={onClose}
          onStop={onStop}
        />
      </div>

      {displayPrice != null && (
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-2xl font-bold text-primary-600 dark:text-primary-400">
            {packPrice(priceText(displayPrice), pack)}
          </span>
          {mrp != null && mrp > displayPrice && (
            <span className="text-sm text-foreground-muted line-through">
              {priceText(mrp)}
            </span>
          )}
          {mrpDiscountPct(mrp, displayPrice) > 0 && (
            <span className="ui-badge rounded-full bg-accent-500 px-2 py-0.5 text-xs font-semibold text-white">
              {t('product.price.off', { percent: mrpDiscountPct(mrp, displayPrice) })}
            </span>
          )}
        </div>
      )}
      {displayPrice != null && announcesReduction(displayPrice, mrp, discountPct) && <PriorPriceNote prior={priorPrice} />}
      <PackNote pack={pack} className="-mt-2" />

      {!isDigital && (
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-foreground">{t('product.quantity.label')}</span>
          <div className="flex items-center gap-1">
            <StepButton onClick={dec} disabled={qty <= least} label={t('card.quickAdd.decrease')}>
              &#8722;
            </StepButton>
            <span className="w-10 sm:w-8 text-center text-base sm:text-sm font-semibold text-foreground tabular-nums">
              {qty}
            </span>
            <StepButton onClick={inc} disabled={qty >= most} label={t('card.quickAdd.increase')}>
              &#43;
            </StepButton>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={e => {
          onStop(e)
          onAdd()
        }}
        disabled={adding || inStock === false}
        className="ui-btn w-full min-h-control md:min-h-0 bg-accent-500 hover:bg-accent-600 disabled:opacity-60 text-white text-sm font-semibold py-2.5 max-md:py-2 rounded-lg transition-colors"
      >
        {isDigital
          ? adding
            ? t('product.actions.processing')
            : t('product.actions.buyNow')
          : adding
            ? t('product.actions.adding')
            : t('card.addToCart')}
      </button>
    </div>
  )

  if (typeof document === 'undefined') return null

  const overlay = (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
      onClick={onStop}
      role="dialog"
      aria-modal="true"
      aria-label={isDigital ? t('product.sticky.quickBuy') : t('product.sticky.quickAdd')}
    >
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <motion.div
        initial={prefersReduced ? false : { y: '100%', opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
        onClick={onStop}
        className="relative w-full sm:w-[26rem] sm:max-w-[calc(100vw-2rem)] max-sm:max-h-[92dvh] max-sm:overflow-y-auto max-sm:overscroll-contain ui-raised bg-surface-elevated rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 pb-[calc(1.25rem+max(0.75rem,env(safe-area-inset-bottom)))] sm:pb-5"
      >
        <div className="w-10 h-1 bg-border-default rounded-full mx-auto mb-4 sm:hidden" />
        {body}
      </motion.div>
    </div>
  )

  return createPortal(overlay, document.body)
}

function StepButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: (e: React.MouseEvent) => void
  disabled: boolean
  label: string
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="ui-btn w-control h-control md:w-7 md:h-7 rounded-full border border-border-default bg-surface-secondary text-foreground flex items-center justify-center text-lg sm:text-base leading-none disabled:opacity-40 hover:border-accent-400 transition-colors"
    >
      {children}
    </button>
  )
}

function PlusIcon() {
  return (
    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  )
}
