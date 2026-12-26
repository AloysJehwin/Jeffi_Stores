'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { cartCouponHref, couponLookup, urlCoupon, urlCouponCode } from '@/components/visitor/coupons/terms'
import { digitalLinesSubtotal } from '@/components/visitor/cart/digital-lines'

// The cart page's state and actions, shared by the built-in cart and the AI-placed cart parts. Moved as-is from the
// old CartClient: coupon apply/remove, the URL coupon, quantities, save for later and the start of checkout.

export interface AppliedCoupon {
  couponId: string
  code: string
  description: string | null
  discountAmount: number
}

type CartApi = ReturnType<typeof useCart>
export type CartLine = CartApi['cartItems'][number]

export interface CartParts extends CartApi {
  user: ReturnType<typeof useAuth>['user']
  unsure: boolean
  gstEnabled: boolean
  hasInactiveItems: boolean
  updatingItems: Set<string>
  couponCode: string
  setCouponCode: (v: string) => void
  appliedCoupon: AppliedCoupon | null
  couponLoading: boolean
  couponError: string
  setCouponError: (v: string) => void
  /** Set when the coupon check found nobody signed in: sign in, then back to the cart, where the code applies itself. */
  couponSignInHref: string | null
  handleApplyCoupon: (code?: string) => void
  handleRemoveCoupon: () => void
  couponNotice: ReactNode
  proceedingToCheckout: boolean
  proceedToCheckout: () => Promise<void>
  handleQuantityChange: (cartItemId: string, newQuantity: number) => Promise<void>
  handleRemove: (cartItemId: string) => Promise<void>
  handleSaveForLater: (cartItemId: string) => Promise<void>
  handleMoveToCart: (cartItemId: string) => Promise<void>
  handleAddonsChange: (cartItemId: string, addonIds: string[]) => Promise<void>
  total: number
  /** Services and warranty, added after the coupon (not part of the goods subtotal). */
  addonsTotal: number
  physicalTotal: number
  tax: number
  discount: number
  finalTotal: number
}

const CartPartsContext = createContext<CartParts | null>(null)

/** The cart parts' shared state, or null outside a cart page (the studio preview renders sample lines instead). */
export const useCartParts = () => useContext(CartPartsContext)

/** Mounted once per cart page; a nested provider reuses the outer one, so every part shares one cart. */
export function CartPartsProvider({ children }: { children: ReactNode }) {
  const outer = useContext(CartPartsContext)
  return outer ? <>{children}</> : <CartPartsRoot>{children}</CartPartsRoot>
}

function CartPartsRoot({ children }: { children: ReactNode }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const tCommon = useTranslations('common')
  const cart = useCart()
  const { cartItems, isLoading, removeFromCart, updateQuantity, saveForLater, moveToCart, getCartTotal, getCartTax, getAddonsTotal, setLineAddons } = cart
  const gstEnabled = useStoreConfig().flags.gstEnabled
  const hasInactiveItems = cartItems.some((item: any) => item.products?.is_active === false)
  const { user, isLoading: authLoading, unsure } = useAuth()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [updatingItems, setUpdatingItems] = useState<Set<string>>(new Set())
  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null)
  const [couponLoading, setCouponLoading] = useState(false)
  const [couponError, setCouponError] = useState('')
  const [couponSignInHref, setCouponSignInHref] = useState<string | null>(null)
  const [proceedingToCheckout, setProceedingToCheckout] = useState(false)
  const router = useLocaleRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  // ?coupon=CODE (or a legacy ?couponId=) from a win card or an old checkout link.
  const fromUrl = urlCoupon(searchParams)
  const urlCode = urlCouponCode(fromUrl)
  const urlKey = fromUrl ? JSON.stringify(fromUrl) : null
  const consumedUrlCoupon = useRef<string | null>(null)

  const applyCoupon = async (input: { code: string } | { couponId: string }) => {
    setCouponLoading(true)
    setCouponError('')
    setCouponSignInHref(null)
    try {
      const res = await fetch('/api/coupons/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...input, subtotal: getCartTotal() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setCouponError(data.error || t('cartScreen.coupon.invalid'))
        if (res.status === 401) setCouponSignInHref(`/login?redirect=${encodeURIComponent('code' in input ? cartCouponHref(input.code) : '/cart')}`)
      } else {
        setAppliedCoupon({
          couponId: data.couponId,
          code: data.code,
          description: data.description,
          discountAmount: data.discountAmount,
        })
        setCouponCode('')
        showToast(t('cartScreen.coupon.appliedToast', { code: data.code, amount: fmt.money(data.discountAmount) }), 'success')
      }
    } catch {
      setCouponError(t('cartScreen.coupon.applyFailed'))
    } finally {
      setCouponLoading(false)
    }
  }

  const handleApplyCoupon = (codeArg?: string) => {
    const code = (codeArg ?? couponCode).trim()
    if (code) void applyCoupon({ code })
  }

  // Apply the URL's coupon once there is something to apply it to, then drop it from the URL so a
  // refresh doesn't re-apply. Signed out or an empty cart keeps it, with a notice.
  useEffect(() => {
    if (!fromUrl || !urlKey) {
      consumedUrlCoupon.current = null
      return
    }
    if (consumedUrlCoupon.current === urlKey) return
    if (isLoading || authLoading || !user || cartItems.length === 0) return
    consumedUrlCoupon.current = urlKey
    if (urlCode) setCouponCode(urlCode)
    void applyCoupon(couponLookup(fromUrl))
    const next = new URLSearchParams(searchParams.toString())
    for (const key of ['coupon', 'couponCode', 'couponId']) next.delete(key)
    const qs = next.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey, isLoading, authLoading, user, cartItems.length])

  const codeTag = (chunks: ReactNode) => <span className="font-mono font-bold text-accent-700 dark:text-accent-300">{chunks}</span>
  const couponNotice =
    !fromUrl || authLoading || (user && cartItems.length > 0) ? null : (
      <div
        role="status"
        className="ui-card mb-4 rounded-lg border border-dashed border-accent-300 dark:border-accent-700 bg-accent-50 dark:bg-accent-900/20 px-4 py-3 text-sm text-foreground-secondary"
      >
        {user ? (
          <>{urlCode ? t.rich('cartScreen.coupon.savedCode', { code: urlCode, b: codeTag }) : t('cartScreen.coupon.savedYour')}</>
        ) : (
          <>
            {urlCode ? t.rich('cartScreen.coupon.signInCode', { code: urlCode, b: codeTag }) : t('cartScreen.coupon.signInYour')}{' '}
            <LocaleLink
              href={`/login?redirect=${encodeURIComponent(`${pathname}?${searchParams.toString()}`)}`}
              className="font-semibold text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300"
            >
              {t('cartScreen.coupon.signIn')}
            </LocaleLink>
          </>
        )}
      </div>
    )

  async function proceedToCheckout() {
    setProceedingToCheckout(true)
    try {
      const res = await fetch('/api/checkout/intents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode: 'cart' }),
      })
      if (res.status === 401) return router.push('/login?redirect=/checkout')
      const data = await res.json()
      if (!res.ok || !data.intent) {
        showToast(data?.error || t('cartScreen.checkoutFailed'), 'error')
        setProceedingToCheckout(false)
        return
      }
      const params = new URLSearchParams({ intent: data.intent })
      if (appliedCoupon) params.set('couponCode', appliedCoupon.code)
      router.push(`/checkout/review?${params.toString()}`)
    } catch {
      showToast(t('cartScreen.unreachable'), 'error')
      setProceedingToCheckout(false)
    }
  }

  const handleQuantityChange = async (cartItemId: string, newQuantity: number) => {
    if (newQuantity < 1) return

    setUpdatingItems(prev => new Set(prev).add(cartItemId))
    try {
      await updateQuantity(cartItemId, newQuantity)
    } catch (error) {
      showToast(error instanceof Error && error.message ? error.message : t('cartScreen.quantityFailed'), 'error')
    } finally {
      setUpdatingItems(prev => {
        const newSet = new Set(prev)
        newSet.delete(cartItemId)
        return newSet
      })
    }
  }

  const handleRemove = async (cartItemId: string) => {
    const ok = await confirm({
      title: t('cartScreen.removeTitle'),
      message: t('cartScreen.removeMessage'),
      confirmLabel: tCommon('actions.remove'),
      cancelLabel: tCommon('actions.cancel'),
      variant: 'danger',
    })
    if (!ok) return
    try {
      await removeFromCart(cartItemId)
      showToast(t('cartScreen.removed'), 'success')
    } catch (error) {
      showToast(t('cartScreen.removeFailed'), 'error')
    }
  }

  const handleSaveForLater = async (cartItemId: string) => {
    try {
      await saveForLater(cartItemId)
      showToast(t('cartScreen.saved'), 'success')
    } catch {
      showToast(t('cartScreen.saveFailed'), 'error')
    }
  }

  const handleMoveToCart = async (cartItemId: string) => {
    setUpdatingItems(prev => new Set(prev).add(cartItemId))
    try {
      await moveToCart(cartItemId)
      showToast(t('cartScreen.moved'), 'success')
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : t('cartScreen.moveFailed'), 'error')
    } finally {
      setUpdatingItems(prev => {
        const next = new Set(prev)
        next.delete(cartItemId)
        return next
      })
    }
  }

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null)
    setCouponError('')
  }

  const total = getCartTotal()
  // Digital lines don't ship, so only physical lines count towards free delivery.
  const physicalTotal = Math.max(0, total - digitalLinesSubtotal(cartItems as any[], gstEnabled))
  const tax = getCartTax()
  const discount = appliedCoupon?.discountAmount ?? 0
  const addonsTotal = getAddonsTotal()
  const finalTotal = Math.max(0, total - discount) + addonsTotal
  const handleAddonsChange = async (cartItemId: string, addonIds: string[]) => {
    try {
      await setLineAddons(cartItemId, addonIds)
    } catch (e: any) {
      showToast(e?.message || t('errors.cart.updateFailed'), 'error')
    }
  }

  const value: CartParts = {
    ...cart,
    user,
    unsure,
    gstEnabled,
    hasInactiveItems,
    updatingItems,
    couponCode,
    setCouponCode,
    appliedCoupon,
    couponLoading,
    couponError,
    setCouponError,
    couponSignInHref,
    handleApplyCoupon,
    handleRemoveCoupon,
    couponNotice,
    proceedingToCheckout,
    proceedToCheckout,
    handleQuantityChange,
    handleRemove,
    handleSaveForLater,
    handleMoveToCart,
    handleAddonsChange,
    total,
    addonsTotal,
    physicalTotal,
    tax,
    discount,
    finalTotal,
  }
  return <CartPartsContext.Provider value={value}>{children}</CartPartsContext.Provider>
}
