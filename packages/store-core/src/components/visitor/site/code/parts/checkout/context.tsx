'use client'

import { createContext, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { ResolvedAddon } from '@/lib/catalog/product-addons-shared'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { isDigitalLine, digitalLinesSubtotal } from '@/components/visitor/cart/digital-lines'
import { urlCoupon, withCoupon } from '@/components/visitor/coupons/terms'
import { trackBeginCheckout } from '@/lib/client/analytics'
import { razorpayDisplayConfig, upiFlag, useUpiPayment, type PaymentChoice } from '@/components/payments'
import { manualChoice, manualMethodIdOf, type PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { watchBankTransfer } from '@/components/payments/razorpay-bank'
import { useFastDelivery } from '@/components/shared/DeliverySpeed'
import { orderOptionCharge } from '@/lib/shipping/option-delivery'
import { crossesCustoms, type ShippingRefusal } from '@/lib/shipping/zones'
import { addressCountry } from '@/lib/site/address-lines'
import type { ShownPrior } from '@/lib/catalog/prior-price-shared'
import { roundStoreCents, roundStoreLine } from '@/lib/orders/store-money'
import { cartLineTotal } from '@/lib/orders/cart-line-price'
import { useCheckoutTax, type CheckoutTax } from '@/components/shared/CheckoutTax'
import { openStripeCheckout, useStripeAvailable } from '@/components/shared/StripePayRow'
import { openPaypalCheckout, usePaypalAvailable } from '@/components/shared/PaypalPayRow'
import { isHosted, type HostedChoice } from '@/components/shared/hosted-pay'

// The checkout page's state and the whole payment flow, shared by the built-in checkout and the AI-placed checkout
// parts. Moved unchanged from the old CheckoutClient: intent and buy-now loading, address and shipping rates, coupon,
// payment method rules, Razorpay (with 3DS reload recovery), UPI, COD and order placement. Parts only read it; the
// one part that submits is PaymentStep, which places this flow's own form and button.

export interface BuyNowItem {
  productId: string
  variantId: string | null
  subVariantId: string | null
  qty: number
  buyMode: string
  buyUnit: string | null
  price: number
  productName: string
  variantName: string | null
  subVariantName: string | null
  sku: string | null
  mrp: number | null
  /** The 30-day prior price on the price's basis (rule 4(13)). */
  prior?: ShownPrior | null
  gstPercentage: number | null
  brandName: string | null
  imageUrl: string | null
  /** Picked services / warranty, priced by the server. */
  addons?: ResolvedAddon[]
  /** Its variant / sub-variant's extra delivery days and charge (the charge is inside the delivery charge). */
  optionExtraDays?: number
  optionExtraCharge?: number
}

type CartApi = ReturnType<typeof useCart>

export interface CheckoutParts {
  /** verifying: a payment is being confirmed; loading: the order isn't ready to show; ready: render the checkout. */
  phase: 'verifying' | 'loading' | 'ready'
  /** The built-in checkout pays on this page, so a PaymentStep part stays empty (one payment flow per page). */
  builtInPayment: boolean
  retryVerify: () => void
  user: ReturnType<typeof useAuth>['user']
  cartItems: CartApi['cartItems']
  cartCount: number
  isBuyNow: boolean
  buyNowItem: BuyNowItem | null
  gstEnabled: boolean
  storeIdentity: ReturnType<typeof useStoreConfig>['identity']
  address: any
  notes: string
  setNotes: (v: string) => void
  couponCode: string | null
  discountAmount: number
  /** What the order is charged for delivery: the fast price once the customer picks it, else the standard rate. */
  shippingCharge: number | null
  /** The standard rate for this address. */
  standardShippingCharge: number | null
  /** Variants' / sub-variants' extra delivery charge, already inside the standard rate. */
  optionCharge: number
  /** Same-day / next-day offer for this address and cart, and the customer's choice. */
  fast: ReturnType<typeof useFastDelivery>
  codFee: number
  serviceable: boolean
  /** Why the address can't be delivered to; abroad it names the zones' reason, never a pincode. */
  notServiceableText?: string
  /** Abroad, a delivery across a customs border: duties may be collected on delivery (DAP). */
  dutyNotice?: boolean
  hasDigital: boolean
  paymentMethod: PaymentChoice | HostedChoice
  choosePayment: (v: PaymentChoice | HostedChoice) => void
  /** Card through the store's own Stripe account (abroad only, off unless switched on). */
  stripeOn: boolean
  /** The store's own PayPal account (abroad only, off unless switched on). */
  paypalOn: boolean
  isRazorpayEnabled: boolean
  upiEnabled: boolean
  upi: ReturnType<typeof useUpiPayment>
  isSubmitting: boolean
  setIsSubmitting: (v: boolean) => void
  error: string
  existingOrder: { id: string; orderNumber: string } | null
  isCancellingPrevious: boolean
  handleCancelPreviousOrder: () => Promise<void>
  handleSubmitOrder: (e: React.FormEvent) => Promise<void>
  subtotal: number
  tax: number
  effectiveCodFee: number
  /** Services and warranty, on top of the goods. */
  addonsTotal: number
  /** The tax a store abroad charges; nothing for an Indian store. */
  storeTax?: CheckoutTax
  finalTotal: number
  codAvailable: boolean
  bankAvailable: boolean
  /** The store's manual methods (PayPal, Wise…) this order may use. */
  manualMethods: PublicManualMethod[]
  noPaymentMethod: boolean
  isOnlinePay: boolean
  submitDisabled: boolean
}

const CheckoutPartsContext = createContext<CheckoutParts | null>(null)

/** The checkout parts' shared state, or null outside a checkout page (the studio preview renders samples instead). */
export const useCheckoutParts = () => useContext(CheckoutPartsContext)

/** Mounted once per checkout page; a nested provider reuses the outer one, so there is only ever one payment flow. */
export function CheckoutProvider({ children, builtInPayment = true }: { children: ReactNode; builtInPayment?: boolean }) {
  const outer = useContext(CheckoutPartsContext)
  if (outer) return <>{children}</>
  return (
    <Suspense>
      <CheckoutRoot builtInPayment={builtInPayment}>{children}</CheckoutRoot>
    </Suspense>
  )
}

function CheckoutRoot({ children, builtInPayment }: { children: ReactNode; builtInPayment: boolean }) {
  const t = useTranslations('checkout')
  const localizedHref = useLocalizedHref()
  const { cartItems, cartCount, getCartTotal, getCartTax, getAddonsTotal, clearCart, refreshCart, isLoading: cartLoading } = useCart()
  const { user, isLoading: authLoading } = useAuth()
  const { showToast } = useToast()
  const isRazorpayEnabled = useStoreConfig().flags.razorpayEnabled
  const isCodSiteEnabled = useStoreConfig().flags.codEnabled
  const isBankSiteEnabled = !!useStoreConfig().flags.bankTransferEnabled
  const isRzpBankEnabled = !!useStoreConfig().flags.razorpayBankTransferEnabled
  const isManualSiteEnabled = !!useStoreConfig().flags.manualPaymentsEnabled
  const storeManualMethods = useStoreConfig().manualMethods
  const storeIdentity = useStoreConfig().identity
  const gstEnabled = useStoreConfig().flags.gstEnabled
  // A fractional buy-now quantity is whole yen in a JPY store, as the order takes it; INR keeps the plain product.
  const currency = useStoreConfig().region?.currency
  const upiEnabled = upiFlag(useStoreConfig().flags)
  const router = useLocaleRouter()
  const searchParams = useSearchParams()

  const intentToken = searchParams.get('intent')
  const [intentMode, setIntentMode] = useState<'cart' | 'buyNow' | null>(null)
  const isBuyNow =
    intentMode === 'buyNow' || (intentMode === null && searchParams.get('buyNow') === '1' && !intentToken)
  const couponId = searchParams.get('couponId')
  // Every redirect off this page hands the coupon on, and sign-in comes back to the full URL.
  const coupon = urlCoupon(searchParams)
  const reviewPath = withCoupon('/checkout/review', coupon, 'review')
  const loginPath = () => {
    const qs = searchParams.toString()
    return `/login?redirect=${encodeURIComponent(qs ? `/checkout?${qs}` : '/checkout')}`
  }
  const recoveringPayment = useRef(false)

  const authWasLoading = useRef(false)
  useEffect(() => {
    if (authLoading) authWasLoading.current = true
  }, [authLoading])
  const [couponCode, setCouponCode] = useState<string | null>(null)
  const [discountAmount, setDiscountAmount] = useState(0)
  const [shippingCharge, setShippingCharge] = useState<number | null>(null)
  const [codFee, setCodFee] = useState<number>(0)
  const [serviceable, setServiceable] = useState<boolean>(true)
  const [noCourier, setNoCourier] = useState(false)
  const [refusal, setRefusal] = useState<ShippingRefusal | null>(null)
  const [rateDigital, setRateDigital] = useState<{ hasDigital: boolean; digitalOnly: boolean } | null>(null)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [address, setAddress] = useState<any>(null)
  const [isLoadingAddress, setIsLoadingAddress] = useState(true)
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentChoice | HostedChoice>(upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : 'cod')
  // Once the customer picks a method the UPI default stops re-applying.
  const payTouched = useRef(false)
  const upi = useUpiPayment({ returnTo: '/account/orders' })
  const [razorpayLoaded, setRazorpayLoaded] = useState(false)
  const [existingOrder, setExistingOrder] = useState<{ id: string; orderNumber: string } | null>(null)
  const [isCancellingPrevious, setIsCancellingPrevious] = useState(false)
  const razorpayOpen = useRef(false)
  const razorpayCleanup = useRef<(() => void) | null>(null)
  const [pendingVerify, setPendingVerify] = useState<{
    razorpayOrderId: string
    razorpayPaymentId: string
    razorpaySignature: string
    draftToken: string
  } | null>(null)

  const [buyNowItem, setBuyNowItem] = useState<BuyNowItem | null>(null)

  useEffect(() => {
    // Recover payment after page reload mid-payment (e.g. 3DS opened new tab)
    try {
      const raw = sessionStorage.getItem('rzp_pending')
      if (raw) {
        const pending = JSON.parse(raw)
        const age = Date.now() - (pending.ts || 0)
        if (age < 1800_000 && pending.draftToken && pending.razorpayOrderId) {
          sessionStorage.removeItem('rzp_pending')
          recoveringPayment.current = true
          if (pending.razorpayPaymentId && pending.razorpaySignature) {
            // Payment IDs present — verify directly
            setPendingVerify(pending)
          } else {
            // No payment IDs yet — check if Razorpay captured it server-side
            setPendingVerify({ ...pending, razorpayPaymentId: '', razorpaySignature: '' })
          }
        } else {
          sessionStorage.removeItem('rzp_pending')
        }
      }
    } catch {}
  }, [])

  // Auto-retry verify on mount if all payment tokens are present
  useEffect(() => {
    if (!pendingVerify) return
    if (pendingVerify.razorpayPaymentId && pendingVerify.razorpaySignature) {
      // Full tokens — verify directly
      setIsSubmitting(true)
      verifyPayment(pendingVerify.razorpayOrderId, pendingVerify.razorpayPaymentId, pendingVerify.razorpaySignature, {
        draftToken: pendingVerify.draftToken,
      }).finally(() => setPendingVerify(null))
    } else {
      // No payment IDs — poll until Razorpay order is paid or times out (~60s)
      setIsSubmitting(true)
      const maxAttempts = 20
      let attempts = 0
      const poll = () => {
        fetch('/api/razorpay/check-pending', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpayOrderId: pendingVerify.razorpayOrderId,
            draftToken: pendingVerify.draftToken,
          }),
        })
          .then(r => r.json())
          .then(data => {
            if (data.order) {
              try {
                sessionStorage.removeItem('rzp_pending')
              } catch {}
              clearCart()
              showToast(t('checkoutScreen.toast.confirmed'), 'success')
              window.location.href = localizedHref(`/account/orders/confirmation?orderId=${data.order.id}`)
            } else if (data.status === 'pending' && attempts < maxAttempts) {
              attempts++
              setTimeout(poll, 3000)
            } else {
              showToast(data.error || t('checkoutScreen.toast.unconfirmed'), 'error')
              setIsSubmitting(false)
              setPendingVerify(null)
            }
          })
          .catch(() => {
            if (attempts < maxAttempts) {
              attempts++
              setTimeout(poll, 3000)
            } else {
              showToast(t('checkoutScreen.toast.unconfirmed'), 'error')
              setIsSubmitting(false)
              setPendingVerify(null)
            }
          })
      }
      poll()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!pendingVerify])

  useEffect(() => {
    if (!authLoading && !user && authWasLoading.current) {
      router.push(loginPath())
      return
    }

    // No intent: an old "use at checkout" link or the cart's sign-in round trip. The cart applies
    // coupons and the review page starts checkout; this page only pays for an intent.
    if (!intentToken && !isBuyNow) {
      if (cartLoading || razorpayOpen.current || recoveringPayment.current) return
      if (coupon || cartCount === 0) router.replace(withCoupon('/cart', coupon, 'cart'))
      else if (!authLoading) router.replace(user ? reviewPath : loginPath())
      return
    }

    const addressId = searchParams.get('addressId')

    if (intentToken) {
      fetch(`/api/checkout/intents/${encodeURIComponent(intentToken)}`, { credentials: 'include' })
        .then(async r => {
          const d = await r.json()
          if (!r.ok) {
            router.push('/')
            return
          }
          if (d.mode === 'cart') {
            setIntentMode('cart')
            const intentAddressId = d.addressId || addressId
            if (!intentAddressId) {
              router.push(reviewPath)
              return
            }
            if (d.shippingCharge != null) setShippingCharge(Number(d.shippingCharge))
            fetchAddress(intentAddressId, d.shippingCharge != null)
            return
          }
          setIntentMode('buyNow')
          if (d.isDigital) setRateDigital({ hasDigital: true, digitalOnly: true })
          setBuyNowItem({
            productId: d.productId,
            variantId: d.variantId || null,
            subVariantId: d.subVariantId || null,
            qty: Number(d.qty),
            buyMode: d.buyMode,
            buyUnit: d.buyUnit || null,
            price: Number(d.price),
            productName: d.productName || '',
            variantName: d.variantName || null,
            subVariantName: d.subVariantName || null,
            sku: d.sku || null,
            mrp: d.mrp != null ? Number(d.mrp) : null,
            prior: d.prior ?? null,
            gstPercentage: d.gstPercentage != null ? Number(d.gstPercentage) : null,
            brandName: d.brandName || null,
            optionExtraDays: Number(d.optionExtraDays ?? 0) || 0,
            optionExtraCharge: Number(d.optionExtraCharge ?? 0) || 0,
            imageUrl: null,
            addons: Array.isArray(d.addons) ? d.addons : [],
          })
          const imageUrl = `/api/products/${d.productId}/primary-image${d.variantId ? `?variantId=${d.variantId}` : ''}`
          fetch(imageUrl)
            .then(r => r.json())
            .then(data => {
              setBuyNowItem(prev => (prev ? { ...prev, imageUrl: data.imageUrl || null } : prev))
            })
            .catch(() => {})
        })
        .catch(() => router.push('/'))
      return
    }

    if (isBuyNow) {
      const productId = searchParams.get('productId')
      const variantId = searchParams.get('variantId')
      const qty = parseFloat(searchParams.get('qty') || '1')
      const buyMode = searchParams.get('buyMode') || 'unit'
      const buyUnit = searchParams.get('buyUnit')

      if (!productId) {
        router.push('/')
        return
      }
      if (!addressId) {
        router.push(reviewPath)
        return
      }

      fetchAddress(addressId, false)

      // Resolve price server-side via intent — never trust URL-provided price
      fetch('/api/checkout/intents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ productId, variantId: variantId || null, qty, buyMode, buyUnit: buyUnit || null }),
      })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(data => {
          if (!data?.intent) {
            router.push('/')
            return
          }
          const next = new URLSearchParams(searchParams.toString())
          next.set('intent', data.intent)
          next.delete('buyNow')
          next.delete('price')
          router.replace(`/checkout?${next.toString()}`)
        })
        .catch(() => router.push('/'))
    }
  }, [cartCount, user, authLoading, cartLoading, router, searchParams, isBuyNow])

  useEffect(() => {
    if (paymentMethod !== 'razorpay') return
    if (razorpayLoaded) return
    if (document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]')) {
      setRazorpayLoaded(true)
      return
    }
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = () => setRazorpayLoaded(true)
    script.onerror = () => showToast(t('checkoutScreen.toast.gatewayFailed'), 'error')
    document.body.appendChild(script)
  }, [paymentMethod, razorpayLoaded])

  // Digital lines never ship (no quote/serviceability) and are online-pay only.
  const hasDigital = isBuyNow ? !!rateDigital?.hasDigital : cartItems.some((i: any) => isDigitalLine(i))
  const allDigital = isBuyNow
    ? !!rateDigital?.digitalOnly
    : cartItems.length > 0 && cartItems.every((i: any) => isDigitalLine(i))

  const fast = useFastDelivery({
    pin: address?.postal_code,
    items:
      isBuyNow && buyNowItem
        ? [{ productId: buyNowItem.productId, variantId: buyNowItem.variantId || null, subVariantId: buyNowItem.subVariantId || null, quantity: Number(buyNowItem.qty), buyUnit: buyNowItem.buyUnit }]
        : cartItems
            .filter((i: any) => !isDigitalLine(i))
            .map((i: any) => ({ productId: i.product_id, variantId: i.variant_id || null, subVariantId: i.sub_variant_id || null, quantity: Number(i.quantity), buyUnit: i.buy_unit || null })),
    isCod: paymentMethod === 'cod',
    skip: allDigital || !serviceable || shippingCharge == null,
  })
  const deliveryCharge = fast.chosen && fast.quote ? fast.quote.charge : shippingCharge
  const deliverySpeed = fast.chosen && fast.quote ? fast.quote.speed : 'standard'
  // For the note only: the server's rate already holds it, by the same rule (also when the rate came with the intent).
  const optionCharge = isBuyNow
    ? (buyNowItem?.optionExtraCharge ?? 0)
    : orderOptionCharge(
        cartItems
          .filter((i: any) => !isDigitalLine(i))
          .map(i => ({ variantId: i.variant_id, subVariantId: i.sub_variant_id, option: { extraDays: 0, extraCharge: Number(i.option_extra_charge ?? 0) } }))
      )

  // Outside India the store's shipping zones price delivery, found by the address's country.
  const storeRegion = useStoreConfig().region
  const abroad = storeRegion?.isIndia === false
  const stripeOn = useStripeAvailable(abroad)
  const paypalOn = usePaypalAvailable(abroad)
  const hostedFirst: HostedChoice | null = stripeOn ? 'stripe' : paypalOn ? 'paypal' : null
  const hostedOff = (paymentMethod === 'stripe' && !stripeOn) || (paymentMethod === 'paypal' && !paypalOn)
  const rateCountryOf = (a: any): string => (abroad && a ? addressCountry(a) : '')

  const fetchShipping = (postalCode: string, country = '') => {
    if (isBuyNow && !buyNowItem) return
    if (!isBuyNow && allDigital) {
      setShippingCharge(0)
      setCodFee(0)
      setServiceable(true)
      return
    }
    const subtotal = isBuyNow
      ? roundStoreLine(buyNowItem!.price * buyNowItem!.qty, currency)
      : Math.max(0, getCartTotal() - digitalLinesSubtotal(cartItems as any[], gstEnabled))
    const items = isBuyNow
      ? [{ productId: buyNowItem!.productId, variantId: buyNowItem!.variantId || null, subVariantId: buyNowItem!.subVariantId || null, quantity: buyNowItem!.qty, buyUnit: buyNowItem!.buyUnit }]
      : cartItems
          .filter((i: any) => !isDigitalLine(i))
          .map(i => ({ productId: i.product_id, variantId: i.variant_id || null, subVariantId: i.sub_variant_id || null, quantity: Number(i.quantity), buyUnit: i.buy_unit || null }))
    if (items.length === 0) return
    fetch('/api/shipping/rate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ destinationPin: postalCode, cartItems: items, subtotal, isCod: paymentMethod === 'cod', ...(country ? { country } : {}) }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (isBuyNow && d) setRateDigital({ hasDigital: !!d.hasDigital, digitalOnly: !!d.digitalOnly })
        if (d?.charge != null) setShippingCharge(Number(d.charge))
        setCodFee(d?.codFee != null ? Number(d.codFee) : 0)
        setServiceable(d?.serviceable !== false)
        setNoCourier(d?.serviceable === false && d?.source === 'no_courier')
        setRefusal(d?.serviceable === false ? (d.refusal ?? 'country') : null)
      })
      .catch(() => {})
  }
  const notServiceableText = !abroad
    ? t(noCourier ? 'checkoutScreen.noCourier' : 'checkoutScreen.notServiceable')
    : refusal === 'weight'
      ? t('zones.tooHeavy')
      : refusal === 'area'
        ? t('zones.areaNotServed')
        : t('zones.countryNotServed')
  const dutyNotice = abroad && serviceable && !!address && !allDigital && crossesCustoms(storeRegion?.country ?? '', addressCountry(address))

  const fetchAddress = async (addressId: string, skipShipping = false) => {
    try {
      const response = await fetch('/api/user/addresses', { credentials: 'include' })
      if (response.status === 401) {
        router.push(loginPath())
        return
      }
      if (response.ok) {
        const data = await response.json()
        const selectedAddr = data.addresses.find((a: any) => a.id === addressId)
        if (selectedAddr) {
          setAddress(selectedAddr)
          if (!skipShipping) fetchShipping(selectedAddr.postal_code, rateCountryOf(selectedAddr))
        } else {
          router.push(reviewPath)
        }
      } else {
        router.push(reviewPath)
      }
    } catch {
      router.push(reviewPath)
    } finally {
      setIsLoadingAddress(false)
    }
  }

  // Re-fetch shipping when cart items change after address is already loaded
  useEffect(() => {
    if (!address?.postal_code && !rateCountryOf(address)) return
    fetchShipping(address.postal_code, rateCountryOf(address))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartItems])

  // Re-fetch shipping when the payment method changes — the COD handling fee
  // only applies to COD orders, so switching to/from COD changes the total.
  useEffect(() => {
    if (!address?.postal_code && !rateCountryOf(address)) return
    fetchShipping(address.postal_code, rateCountryOf(address))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethod])

  // Keep the selected payment method valid: if the current choice becomes unavailable
  // (e.g. razorpay off, or COD disabled at site/product level), fall back to the other.
  useEffect(() => {
    const codOk =
      isCodSiteEnabled &&
      !hasDigital &&
      (isBuyNow || (cartItems.length > 0 && cartItems.every((i: any) => i.products?.is_cod_allowed !== false)))
    const methods = isManualSiteEnabled && !hasDigital ? (storeManualMethods ?? []) : []
    const offline = codOk ? 'cod' : isBankSiteEnabled && !hasDigital ? 'bank_transfer' : methods[0] ? manualChoice(methods[0].id) : null
    const card = hostedFirst
    const manualId = manualMethodIdOf(paymentMethod)
    if (hostedOff) setPaymentMethod(upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : (card ?? offline ?? paymentMethod))
    else if (paymentMethod === 'upi' && !upiEnabled) setPaymentMethod(isRazorpayEnabled ? 'razorpay' : (offline ?? 'upi'))
    else if (paymentMethod === 'razorpay' && !isRazorpayEnabled) setPaymentMethod(upiEnabled ? 'upi' : (offline ?? 'razorpay'))
    else if (paymentMethod === 'cod' && !codOk) setPaymentMethod(upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : (offline ?? 'cod'))
    else if (paymentMethod === 'bank_transfer' && !(isBankSiteEnabled && !hasDigital)) setPaymentMethod(upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : (offline ?? 'bank_transfer'))
    else if (manualId && !methods.some(m => m.id === manualId)) setPaymentMethod(upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : (offline ?? paymentMethod))
    // UPI is the default; adopt it when the flag arrives after first render, unless the customer already chose.
    else if (upiEnabled && paymentMethod !== 'upi' && !payTouched.current) setPaymentMethod('upi')
    // Abroad with no other online method, the card is the default until the customer chooses.
    else if (card && !upiEnabled && !isRazorpayEnabled && !isHosted(paymentMethod) && !payTouched.current) setPaymentMethod(card)
  }, [paymentMethod, isRazorpayEnabled, isCodSiteEnabled, isBankSiteEnabled, isBuyNow, cartItems, hasDigital, upiEnabled, isManualSiteEnabled, storeManualMethods, stripeOn, paypalOn])

  // Start errors surface as toasts; the manual dialog shows its own confirm errors.
  useEffect(() => {
    if (upi.error && !upi.manual) {
      showToast(upi.error, 'error')
      upi.clearError()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upi.error, upi.manual])

  useEffect(() => {
    if (!couponId) return
    const subtotal = isBuyNow ? (buyNowItem ? roundStoreLine(buyNowItem.price * buyNowItem.qty, currency) : 0) : getCartTotal()
    if (subtotal === 0) return
    fetch('/api/coupons/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ couponId, subtotal }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.discountAmount != null) {
          setDiscountAmount(Number(d.discountAmount))
          setCouponCode(d.code || null)
        }
      })
      .catch(() => {})
  }, [couponId, address, buyNowItem])

  // begin_checkout once per visit to the page, after the cart / buy-now line has loaded.
  const beganCheckout = useRef(false)
  useEffect(() => {
    if (beganCheckout.current || (intentToken && intentMode === null)) return
    if (isBuyNow) {
      if (!buyNowItem) return
      beganCheckout.current = true
      trackBeginCheckout([
        {
          sku: buyNowItem.sku,
          name: buyNowItem.productName,
          price: buyNowItem.price,
          quantity: buyNowItem.qty,
          variant: buyNowItem.subVariantName || buyNowItem.variantName,
        },
      ], currency)
      return
    }
    if (cartLoading || cartItems.length === 0) return
    beganCheckout.current = true
    trackBeginCheckout(
      cartItems.map((i: any) => ({
        sku: i.sub_variant?.sku || i.variant?.sku || i.products?.sku,
        name: i.products?.name || '',
        price: Number(
          Number(i.price_at_addition) > 0
            ? i.price_at_addition
            : (i.sub_variant?.price ?? i.variant?.price ?? i.products?.base_price ?? 0)
        ),
        quantity: Number(i.quantity) || 1,
        variant: i.sub_variant?.sub_variant_name || i.variant?.variant_name || null,
      })),
      currency
    )
  }, [isBuyNow, buyNowItem, cartLoading, cartItems, intentToken, intentMode, currency])

  const verifyPayment = async (
    razorpay_order_id: string,
    razorpay_payment_id: string,
    razorpay_signature: string,
    payload: { orderId?: string; draftToken?: string }
  ) => {
    try {
      const response = await fetch('/api/razorpay/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ razorpay_order_id, razorpay_payment_id, razorpay_signature, ...payload }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || t('checkoutScreen.toast.verifyFailed'))

      try {
        sessionStorage.removeItem('rzp_pending')
      } catch {}
      clearCart()
      showToast(t('checkoutScreen.toast.successful'), 'success')
      window.location.href = localizedHref(`/account/orders/confirmation?orderId=${data.order.id}`)
    } catch (err: any) {
      const msg = razorpay_payment_id
        ? t('checkoutScreen.toast.confirmFailed', { paymentId: razorpay_payment_id })
        : err?.message || t('checkoutScreen.toast.verifyFailedSupport')
      showToast(msg, 'error')
      setIsSubmitting(false)
    }
  }

  const initiateRazorpayPayment = async (payload: { orderId?: string; draftToken?: string }) => {
    try {
      const rzpResponse = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const rzpData = await rzpResponse.json()
      if (!rzpResponse.ok) {
        // `message` is also recorded on the order, so it stays English.
        throw Object.assign(new Error(rzpData.error || 'Failed to initiate payment'), {
          shown: rzpData.error || t('checkoutScreen.toast.initiateFailed'),
        })
      }

      // Bank transfer inside Razorpay: closing its window leads to the pending screen.
      const offerBank = isRzpBankEnabled && !hasDigital
      let bank: ReturnType<typeof watchBankTransfer> | undefined
      const awaitTransfer = (orderId: string) => {
        clearCart()
        window.location.href = localizedHref(`/pay/bank/${orderId}`)
      }

      const options = {
        key: rzpData.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: rzpData.amount,
        currency: rzpData.currency,
        name: storeIdentity.name,
        description: t('checkoutScreen.razorpayDescription'),
        order_id: rzpData.razorpayOrderId,
        handler: async function (response: any) {
          // Update sessionStorage with actual payment IDs before verifying
          if (payload.draftToken) {
            try {
              sessionStorage.setItem(
                'rzp_pending',
                JSON.stringify({
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                  draftToken: payload.draftToken,
                  ts: Date.now(),
                })
              )
            } catch {}
          }
          // Bank transfer chosen first, then another method: the order already exists.
          const held = bank?.submitted() ? await bank.orderId() : null
          await verifyPayment(
            response.razorpay_order_id,
            response.razorpay_payment_id,
            response.razorpay_signature,
            held ? { orderId: held } : payload
          )
        },
        prefill: {
          name: address?.full_name || '',
          email: user?.email || '',
          contact: address?.phone || '',
        },
        theme: { color: '#f97316' },
        // UPI has its own section on this page; keep it out of Checkout.
        config: razorpayDisplayConfig({ hideUpi: upiEnabled, hideBankTransfer: !offerBank }),
        redirect: false,
        callback_url: `${window.location.origin}/checkout/payment-callback`,
        modal: {
          ondismiss: function () {
            razorpayOpen.current = false
            razorpayCleanup.current?.()
            razorpayCleanup.current = null
            try {
              sessionStorage.removeItem('rzp_pending')
            } catch {}
            if (bank?.submitted()) {
              void bank.orderId().then(id => (id ? awaitTransfer(id) : setIsSubmitting(false)))
              return
            }
            if (payload.orderId) {
              fetch(`/api/orders/${payload.orderId}`, {
                method: 'DELETE',
                credentials: 'include',
                keepalive: true,
              }).catch(() => {})
            }
            setIsSubmitting(false)
            showToast(t('checkoutScreen.toast.cancelled'), 'info')
          },
        },
      }

      const rzp = new (window as any).Razorpay(options)
      if (offerBank) bank = watchBankTransfer(rzp, { razorpayOrderId: rzpData.razorpayOrderId, ...payload })
      rzp.on('payment.failed', function (response: any) {
        razorpayOpen.current = false
        razorpayCleanup.current?.()
        razorpayCleanup.current = null
        if (payload.orderId) {
          fetch(`/api/orders/${payload.orderId}/payment-failed`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ errorDescription: response.error.description }),
            keepalive: true,
          }).catch(() => {})
          window.location.href = localizedHref(`/account/orders/${payload.orderId}`)
        } else {
          showToast(response.error?.description || t('checkoutScreen.toast.failed'), 'error')
          setIsSubmitting(false)
        }
      })

      razorpayOpen.current = true
      if (payload.draftToken) {
        try {
          sessionStorage.setItem(
            'rzp_pending',
            JSON.stringify({
              razorpayOrderId: rzpData.razorpayOrderId,
              razorpayPaymentId: '',
              razorpaySignature: '',
              draftToken: payload.draftToken,
              ts: Date.now(),
            })
          )
        } catch {}
      }

      const onBeforeUnload = (e: BeforeUnloadEvent) => {
        if (!razorpayOpen.current) return
        e.preventDefault()
        e.returnValue = ''
      }
      window.addEventListener('beforeunload', onBeforeUnload)
      razorpayCleanup.current = () => {
        window.removeEventListener('beforeunload', onBeforeUnload)
      }

      rzp.open()
    } catch (err: any) {
      if (payload.orderId) {
        await fetch(`/api/orders/${payload.orderId}/payment-failed`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ errorDescription: err.message }),
        }).catch(() => {})
        window.location.href = localizedHref(`/account/orders/${payload.orderId}`)
      } else {
        showToast(err?.shown || err?.message || t('checkoutScreen.toast.startFailed'), 'error')
        setIsSubmitting(false)
      }
    }
  }

  const handleCancelPreviousOrder = async () => {
    if (!existingOrder) return
    setIsCancellingPrevious(true)
    try {
      const response = await fetch(`/api/orders/${existingOrder.id}/cancel`, { method: 'POST', credentials: 'include' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || t('checkoutScreen.toast.cancelOrderFailed'))
      setExistingOrder(null)
      setError('')
      showToast(t('checkoutScreen.toast.previousCancelled'), 'success')
    } catch (err: any) {
      showToast(err.message, 'error')
    } finally {
      setIsCancellingPrevious(false)
    }
  }

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsSubmitting(true)

    if (!address) {
      setError(t('checkoutScreen.problem.selectAddress'))
      setIsSubmitting(false)
      return
    }

    if (!serviceable) {
      setError(notServiceableText)
      setIsSubmitting(false)
      return
    }

    if (
      noPaymentMethod ||
      hostedOff ||
      (paymentMethod === 'upi' && !upiEnabled) ||
      (paymentMethod === 'razorpay' && !isRazorpayEnabled) ||
      (paymentMethod === 'cod' && !codAvailable) ||
      (paymentMethod === 'bank_transfer' && !bankAvailable) ||
      (chosenManualId != null && !chosenManual)
    ) {
      setError(t('checkoutScreen.problem.noMethod'))
      setIsSubmitting(false)
      return
    }

    try {
      if (paymentMethod === 'razorpay' || paymentMethod === 'upi' || isHosted(paymentMethod)) {
        const draftBody: any = {
          mode: isBuyNow ? 'buyNow' : 'cart',
          addressId: searchParams.get('addressId'),
          notes,
          couponId: couponId || null,
          deliverySpeed,
        }
        if (intentToken) {
          draftBody.intent = intentToken
        } else if (isBuyNow && buyNowItem) {
          draftBody.item = {
            productId: buyNowItem.productId,
            variantId: buyNowItem.variantId,
            subVariantId: buyNowItem.subVariantId,
            qty: buyNowItem.qty,
            buyMode: buyNowItem.buyMode,
            buyUnit: buyNowItem.buyUnit,
            price: buyNowItem.price,
          }
        }

        const draftRes = await fetch('/api/orders/draft', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draftBody),
        })
        const draftData = await draftRes.json()

        if (draftRes.status === 409 && draftData.sameDayUnavailable) {
          fast.reset()
          setError(draftData.error)
          setIsSubmitting(false)
          return
        }
        if (draftRes.status === 409 && draftData.existingOrderId) {
          setExistingOrder({ id: draftData.existingOrderId, orderNumber: draftData.existingOrderNumber })
          setError(draftData.error)
          setIsSubmitting(false)
          return
        }
        if (draftData.code === 'CART_CHANGED') void refreshCart()
        if (!draftRes.ok) throw new Error(draftData.error || t('checkoutScreen.toast.startFailed'))

        if (isHosted(paymentMethod)) {
          // Leaves for Stripe's or PayPal's page; the order is made once the company confirms the payment.
          const failed = await (paymentMethod === 'stripe' ? openStripeCheckout : openPaypalCheckout)({
            draftToken: draftData.draftToken,
            ordersPath: localizedHref('/account/orders'),
            cancelPath: `${window.location.pathname}${window.location.search}`,
            locale: document.documentElement.lang || undefined,
          })
          if (failed != null) {
            setError(failed || t('checkoutScreen.toast.startFailed'))
            setIsSubmitting(false)
          }
          return
        }
        if (paymentMethod === 'upi') {
          // PhonePe leaves the page; manual opens the UTR dialog (the draft commits on confirm).
          const started = await upi.start({ purpose: 'order_draft', draftToken: draftData.draftToken })
          if (!started || started.mode === 'manual') setIsSubmitting(false)
          return
        }
        await initiateRazorpayPayment({ draftToken: draftData.draftToken })
        return
      }

      const endpoint = isBuyNow ? '/api/orders/create-direct' : '/api/orders/create'
      const body: any = {
        shippingAddress: {
          fullName: address.full_name,
          addressLine1: address.address_line1,
          addressLine2: address.address_line2,
          landmark: address.landmark,
          city: address.city,
          state: address.state,
          postalCode: address.postal_code,
          country: address.country,
          phone: address.phone,
        },
        notes,
        paymentMethod: chosenManual ? 'manual_method' : paymentMethod,
        manualMethodId: chosenManual?.id ?? null,
        couponId: couponId || null,
        discountAmount: discountAmount || 0,
        shippingAmount: deliveryCharge ?? 0,
        codFeeAmount: paymentMethod === 'cod' ? codFee : 0,
        deliverySpeed,
      }

      if (isBuyNow && buyNowItem) {
        body.item = {
          productId: buyNowItem.productId,
          variantId: buyNowItem.variantId,
          subVariantId: buyNowItem.subVariantId,
          qty: buyNowItem.qty,
          buyMode: buyNowItem.buyMode,
          buyUnit: buyNowItem.buyUnit,
          price: buyNowItem.price,
        }
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      const data = await response.json()

      if (response.status === 409 && data.sameDayUnavailable) {
        fast.reset()
        setError(data.error)
        setIsSubmitting(false)
        return
      }
      if (response.status === 409 && data.existingOrderId) {
        setExistingOrder({ id: data.existingOrderId, orderNumber: data.existingOrderNumber })
        setError(data.error)
        setIsSubmitting(false)
        return
      }

      if (data.code === 'CART_CHANGED') void refreshCart()
      if (!response.ok) {
        throw new Error(data.error || t('checkoutScreen.toast.createFailed'))
      }

      if (!isBuyNow) clearCart()
      router.push(
        paymentMethod === 'bank_transfer' ? `/pay/bank/${data.order.id}` : chosenManual ? `/pay/manual/${data.order.id}` : `/account/orders/confirmation?orderId=${data.order.id}`
      )
    } catch (err: any) {
      showToast(err.message, 'error')
      setIsSubmitting(false)
    }
  }

  const subtotal = isBuyNow ? (buyNowItem ? roundStoreLine(buyNowItem.price * buyNowItem.qty, currency) : 0) : getCartTotal()
  const tax = isBuyNow ? 0 : getCartTax()
  const effectiveCodFee = paymentMethod === 'cod' ? codFee : 0
  const addonsTotal = isBuyNow
    ? roundStoreCents((buyNowItem?.addons ?? []).reduce((s, a) => s + Number(a.total || 0), 0), currency)
    : getAddonsTotal()
  const addonLine = (a: { total?: number | string | null }) => ({ amount: Number(a.total || 0) })
  const storeTax = useCheckoutTax(
    abroad && address && (allDigital || deliveryCharge != null)
      ? {
          lines: isBuyNow
            ? [{ productId: buyNowItem?.productId, amount: subtotal }, ...(buyNowItem?.addons ?? []).map(addonLine)]
            : cartItems.flatMap(i => [{ productId: i.product_id, amount: cartLineTotal(i, gstEnabled, currency) }, ...(i.addons ?? []).map(addonLine)]),
          discount: discountAmount,
          shipping: deliveryCharge ?? 0,
          country: addressCountry(address),
          state: address.state,
        }
      : null
  )
  const finalTotal = Math.max(0, subtotal - discountAmount + (deliveryCharge ?? 0) + effectiveCodFee) + addonsTotal + storeTax.added

  // COD is available only when enabled at BOTH the site level AND for every item in the order.
  const codAvailable =
    isCodSiteEnabled &&
    !hasDigital &&
    (isBuyNow
      ? true // buy-now: is_cod_allowed not in intent payload, allow by default; server will validate
      : cartItems.length > 0 && cartItems.every((item: any) => item.products?.is_cod_allowed !== false))

  const bankAvailable = isBankSiteEnabled && !hasDigital
  const manualMethods = isManualSiteEnabled && !hasDigital ? (storeManualMethods ?? []) : []
  const chosenManualId = manualMethodIdOf(paymentMethod)
  const chosenManual = chosenManualId ? (manualMethods.find(m => m.id === chosenManualId) ?? null) : null
  const noPaymentMethod = !isRazorpayEnabled && !codAvailable && !bankAvailable && !upiEnabled && manualMethods.length === 0 && !hostedFirst
  const isOnlinePay = paymentMethod === 'razorpay' || paymentMethod === 'upi' || isHosted(paymentMethod)
  const submitDisabled =
    isSubmitting ||
    !serviceable ||
    storeTax.pending ||
    hostedOff ||
    (paymentMethod === 'upi' && !upiEnabled) ||
    (paymentMethod === 'razorpay' && (!isRazorpayEnabled || !razorpayLoaded)) ||
    (paymentMethod === 'cod' && !codAvailable) ||
    (paymentMethod === 'bank_transfer' && !bankAvailable) ||
    (chosenManualId != null && !chosenManual)

  const phase: CheckoutParts['phase'] = pendingVerify
    ? 'verifying'
    : authLoading || cartLoading || isLoadingAddress || !user || (!isBuyNow && cartCount === 0) || !address
      ? 'loading'
      : 'ready'

  const retryVerify = () => {
    if (!pendingVerify) return
    setIsSubmitting(true)
    verifyPayment(pendingVerify.razorpayOrderId, pendingVerify.razorpayPaymentId, pendingVerify.razorpaySignature, {
      draftToken: pendingVerify.draftToken,
    }).finally(() => setPendingVerify(null))
  }

  const choosePayment = (v: PaymentChoice | HostedChoice) => {
    payTouched.current = true
    setPaymentMethod(v)
  }

  const value: CheckoutParts = {
    phase,
    builtInPayment,
    retryVerify,
    user,
    cartItems,
    cartCount,
    isBuyNow,
    buyNowItem,
    gstEnabled,
    storeIdentity,
    address,
    notes,
    setNotes,
    couponCode,
    discountAmount,
    shippingCharge: deliveryCharge,
    standardShippingCharge: shippingCharge,
    optionCharge,
    fast,
    codFee,
    serviceable,
    notServiceableText,
    dutyNotice,
    hasDigital,
    paymentMethod,
    choosePayment,
    stripeOn,
    paypalOn,
    isRazorpayEnabled,
    upiEnabled,
    upi,
    isSubmitting,
    setIsSubmitting,
    error,
    existingOrder,
    isCancellingPrevious,
    handleCancelPreviousOrder,
    handleSubmitOrder,
    subtotal,
    tax,
    effectiveCodFee,
    addonsTotal,
    storeTax,
    finalTotal,
    codAvailable,
    bankAvailable,
    manualMethods,
    noPaymentMethod,
    isOnlinePay,
    submitDisabled,
  }
  return <CheckoutPartsContext.Provider value={value}>{children}</CheckoutPartsContext.Provider>
}
