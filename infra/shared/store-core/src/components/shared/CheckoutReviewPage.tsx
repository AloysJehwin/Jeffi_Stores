'use client'

import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { useCart } from '@/contexts/CartContext'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, ltrText } from '@jeffi/i18n'
import { useEffect, useState, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import AddressFormModal from '@/components/visitor/AddressFormModal'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import CouponHintBanner from '@/components/visitor/CouponHintBanner'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import { mrpDiscountPct } from '@/lib/catalog/pricing'
import { round2 } from '@/lib/catalog/gst'
import { cartLineTotal, cartLineUnitPrice } from '@/lib/orders/cart-line-price'
import { roundStoreLine, roundStoreMoney } from '@/lib/orders/store-money'
import { bp } from '@/lib/shared/business-path'
import { addressCountry, countryLine, localityLine } from '@/lib/site/address-lines'
import CheckoutRecapSummary from '@/components/storefront-ai/CheckoutRecapSummary'
import { isDigitalLine, digitalLinesSubtotal } from '@/components/visitor/cart/digital-lines'
import { orderOptionCharge } from '@/lib/shipping/option-delivery'
import { crossesCustoms, type ShippingRefusal } from '@/lib/shipping/zones'
import { isEuropeanStore } from '@/lib/legals/europe'
import { PaymentSections, UpiManualDialog, razorpayDisplayConfig, upiFlag, useUpiPayment, type PaymentChoice } from '@/components/payments'
import { manualChoice, manualMethodIdOf } from '@/lib/payments/manual-methods/catalog'
import { watchBankTransfer } from '@/components/payments/razorpay-bank'
import { couponLookup, urlCoupon, urlCouponCode, withCoupon } from '@/components/visitor/coupons/terms'
import { CheckoutReviewSkeleton } from '@/components/visitor/skeletons/commerce'
import UnitLabel from '@/components/shared/UnitLabel'
import { AddonLineList } from '@/components/shared/CartLineAddons'
import { DeliverySpeedPicker, LineDeliveryNote, OptionChargeNote, useFastDelivery, type FastQuoteItem } from '@/components/shared/DeliverySpeed'
import type { ResolvedAddon } from '@/lib/catalog/product-addons-shared'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { TaxRows, useCheckoutTax } from '@/components/shared/CheckoutTax'
import StripePayRow, { openStripeCheckout, useStripeAvailable } from '@/components/shared/StripePayRow'
import PaypalPayRow, { PaypalDeclined, openPaypalCheckout, usePaypalAvailable } from '@/components/shared/PaypalPayRow'
import { isHosted, type HostedChoice } from '@/components/shared/hosted-pay'
import { shownPrior, type ShownPrior } from '@/lib/catalog/prior-price-shared'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'

interface CouponResult {
  couponId: string
  code: string
  description: string | null
  discountType: string
  discountValue: number
  discountAmount: number
}

function CheckoutReviewPage({ isBusiness }: { isBusiness: boolean }) {
  const { cartItems, cartCount, getCartTotal, getCartTax, getAddonsTotal, clearCart, refreshCart, isLoading: cartLoading } = useCart()
  const [buyNowAddons, setBuyNowAddons] = useState<ResolvedAddon[]>([])
  const { user, isLoading: authLoading } = useAuth()
  const { showToast } = useToast()
  const isRazorpayEnabled = useStoreConfig().flags.razorpayEnabled
  const isCodSiteEnabled = useStoreConfig().flags.codEnabled
  const isBankSiteEnabled = !!useStoreConfig().flags.bankTransferEnabled
  const isRzpBankEnabled = !!useStoreConfig().flags.razorpayBankTransferEnabled
  const isManualSiteEnabled = !!useStoreConfig().flags.manualPaymentsEnabled
  const storeManualMethods = useStoreConfig().manualMethods
  const gstEnabled = useStoreConfig().flags.gstEnabled
  const upiEnabled = upiFlag(useStoreConfig().flags)
  const channels = useMessagingChannels()
  const updatesVia = user?.orderUpdates?.channel ?? (channels.whatsapp ? (channels.sms ? 'whatsappSms' : 'whatsapp') : channels.sms ? 'sms' : 'email')
  const t = useTranslations('ui.checkoutReview')
  const ta = useTranslations('ui.address')
  const tc = useTranslations('common')
  const tpay = useTranslations('checkout.checkoutScreen')
  const taddons = useTranslations('checkout.addons')
  // Rupee stores keep this page's rupee messages; other currencies print formatted amounts.
  const tamount = useTranslations('checkout.reviewAmounts')
  const prices = useShopperPrices()
  const two = (n: number) => prices.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const locale = useLocale()
  const localize = useLocalizedHref()
  const storeName = useStoreConfig().identity.name
  // Outside India delivery is priced by the store's shipping zones (lib/shipping/zones).
  const storeRegion = useStoreConfig().region
  const abroad = storeRegion?.isIndia === false
  // In Europe the button that places a shopper's order must say it costs money, whatever the method (§ 312j (3) BGB).
  const orderAndPay = !isBusiness && isEuropeanStore(storeRegion?.country)
  const tzone = useTranslations('checkout.zones')
  const router = useRouter()
  const searchParams = useSearchParams()

  const portalHeader: Record<string, string> = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
  const reviewPath = isBusiness ? bp('/business/checkout/review') : '/checkout/review'
  const cartPath = isBusiness ? bp('/business/cart') : '/cart'
  const homePath = isBusiness ? bp('/business') : '/'
  const ordersPath = isBusiness ? bp('/business/account/orders') : '/account/orders'
  const signinPath = (redirect: string) =>
    isBusiness
      ? bp(`/business/signin?redirect=${encodeURIComponent(redirect)}`)
      : `/login?redirect=${encodeURIComponent(redirect)}`

  const intentToken = searchParams.get('intent')
  const [intentMode, setIntentMode] = useState<'cart' | 'buyNow' | null>(intentToken ? 'buyNow' : null)
  const isBuyNow =
    intentMode === 'buyNow' || (intentMode === null && searchParams.get('buyNow') === '1' && !intentToken)

  const authWasLoading = useRef(false)
  const intentFetched = useRef(false)
  useEffect(() => {
    if (authLoading) authWasLoading.current = true
  }, [authLoading])

  const [selectedAddress, setSelectedAddress] = useState<any>(null)
  const [addresses, setAddresses] = useState<any[]>([])
  const [isLoadingAddresses, setIsLoadingAddresses] = useState(false)
  const [showAddressModal, setShowAddressModal] = useState(false)

  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState<CouponResult | null>(null)
  const [couponError, setCouponError] = useState('')
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false)

  const [businessDiscountAmount, setBusinessDiscountAmount] = useState(0)

  const [shippingCharge, setShippingCharge] = useState<number | null>(null)
  const [shippingMeta, setShippingMeta] = useState<{
    source?: string
    freeShippingThreshold?: number
  } | null>(null)
  const [isLoadingShipping, setIsLoadingShipping] = useState(false)
  const [shippingError, setShippingError] = useState('')
  const [serviceable, setServiceable] = useState<boolean>(true)
  const [noCourier, setNoCourier] = useState(false)
  // Buy-now learns digitalness from the rate quote (the intent payload doesn't carry it).
  const [rateDigital, setRateDigital] = useState<{ hasDigital: boolean; digitalOnly: boolean } | null>(null)
  const [minOrderAmount, setMinOrderAmount] = useState(0)

  // Payment state
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [notes, setNotes] = useState('')
  // 'stripe' / 'paypal': paid on the company's page, on the store's own account (a store abroad, when the platform offers it).
  const [paymentMethod, setPaymentMethod] = useState<PaymentChoice | HostedChoice>(
    upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : isBusiness ? 'manual' : 'cod'
  )
  // Once the customer picks a method the UPI default stops re-applying.
  const payTouched = useRef(false)
  const upi = useUpiPayment({
    returnTo: localize(ordersPath),
    headers: portalHeader,
    returnPath: id => (isBusiness ? bp(`/business/pay/upi/${id}/return`) : localize(`/pay/upi/${id}/return`)),
  })
  const [razorpayLoaded, setRazorpayLoaded] = useState(false)
  const [existingOrder, setExistingOrder] = useState<{ id: string; orderNumber: string } | null>(null)
  const [isCancellingPrevious, setIsCancellingPrevious] = useState(false)
  const razorpayOpen = useRef(false)
  /** The order is in: the emptied cart must not send the shopper to the cart page. */
  const placed = useRef(false)
  const razorpayCleanup = useRef<(() => void) | null>(null)
  const [pendingVerify, setPendingVerify] = useState<{
    razorpayOrderId: string
    razorpayPaymentId: string
    razorpaySignature: string
    draftToken: string
  } | null>(null)

  const [buyNowItem, setBuyNowItem] = useState<{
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
    prior: ShownPrior | null
    gstPercentage: number | null
    brandName: string | null
    imageUrl: string | null
    extraDeliveryDays: number
    handlingDays: number | null
    optionExtraDays: number
    optionExtraCharge: number
  } | null>(null)

  const storageKey = isBusiness ? 'rzp_pending_biz' : 'rzp_pending'
  const callbackPath = isBusiness ? '/business/checkout/payment-callback' : '/checkout/payment-callback'

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey)
      if (raw) {
        const pending = JSON.parse(raw)
        const age = Date.now() - (pending.ts || 0)
        if (age < 1800_000 && pending.draftToken && pending.razorpayOrderId) {
          sessionStorage.removeItem(storageKey)
          setPendingVerify(
            pending.razorpayPaymentId && pending.razorpaySignature
              ? pending
              : { ...pending, razorpayPaymentId: '', razorpaySignature: '' }
          )
        } else {
          sessionStorage.removeItem(storageKey)
        }
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (!pendingVerify) return
    if (pendingVerify.razorpayPaymentId && pendingVerify.razorpaySignature) {
      setIsSubmitting(true)
      verifyPayment(pendingVerify.razorpayOrderId, pendingVerify.razorpayPaymentId, pendingVerify.razorpaySignature, {
        draftToken: pendingVerify.draftToken,
      }).finally(() => setPendingVerify(null))
    } else {
      setIsSubmitting(true)
      const maxAttempts = 20
      let attempts = 0
      const poll = () => {
        fetch('/api/razorpay/check-pending', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...portalHeader },
          body: JSON.stringify({
            razorpayOrderId: pendingVerify.razorpayOrderId,
            draftToken: pendingVerify.draftToken,
          }),
        })
          .then(r => r.json())
          .then(data => {
            if (data.order) {
              try {
                sessionStorage.removeItem(storageKey)
              } catch {}
              clearCart()
              showToast(t('paymentConfirmed'), 'success')
              window.location.href = localize(`${ordersPath}/${data.order.id}`)
            } else if (data.status === 'pending' && attempts < maxAttempts) {
              attempts++
              setTimeout(poll, 3000)
            } else {
              setSubmitError(data.error || t('errors.confirmUnknown'))
              setIsSubmitting(false)
              setPendingVerify(null)
            }
          })
          .catch(() => {
            if (attempts < maxAttempts) {
              attempts++
              setTimeout(poll, 3000)
            } else {
              setSubmitError(t('errors.confirmUnknown'))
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
    fetch('/api/store-settings', { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (typeof d.minOrderAmount === 'number') setMinOrderAmount(d.minOrderAmount)
      })
      .catch(() => {})
  }, [])

  const addressesFetched = useRef(false)

  useEffect(() => {
    if (user && !addressesFetched.current) {
      addressesFetched.current = true
      setIsLoadingAddresses(true)
      fetchAddresses()
    }
  }, [user])

  useEffect(() => {
    const unauthCondition = isBusiness ? !authLoading && !user && authWasLoading.current : !authLoading && !user

    if (unauthCondition) {
      // The whole query (intent, coupon) survives the sign-in.
      const qs = searchParams.toString()
      router.push(localize(signinPath(qs ? `${reviewPath}?${qs}` : reviewPath)))
      return
    }

    if (intentToken) {
      if (intentFetched.current) return
      intentFetched.current = true
      fetch(`/api/checkout/intents/${encodeURIComponent(intentToken)}`, {
        credentials: 'include',
        headers: { ...portalHeader },
      })
        .then(async r => {
          const d = await r.json()
          if (!r.ok) {
            router.push(localize(homePath))
            return
          }
          if (d.mode === 'cart') {
            setIntentMode('cart')
            return
          }
          setIntentMode('buyNow')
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
            imageUrl: null,
            extraDeliveryDays: Number(d.extraDeliveryDays ?? 0),
            handlingDays: d.handlingDays != null ? Number(d.handlingDays) : null,
            optionExtraDays: Number(d.optionExtraDays ?? 0),
            optionExtraCharge: Number(d.optionExtraCharge ?? 0),
          })
          setBuyNowAddons(Array.isArray(d.addons) ? d.addons : [])
          if (d.businessDiscount != null && Number(d.businessDiscount) > 0) {
            setBusinessDiscountAmount(round2(Number(d.businessDiscount)))
          }
          const imageUrl = `/api/products/${d.productId}/primary-image${d.variantId ? `?variantId=${d.variantId}` : ''}`
          fetch(imageUrl, { credentials: 'include' })
            .then(r => r.json())
            .then(data => {
              setBuyNowItem(prev => (prev ? { ...prev, imageUrl: data.imageUrl || null } : prev))
            })
            .catch(() => {})
        })
        .catch(() => router.push(localize(homePath)))
      return
    }

    if (isBuyNow) {
      const productId = searchParams.get('productId')
      const variantId = searchParams.get('variantId')
      const subVariantId = searchParams.get('subVariantId')
      const qty = parseFloat(searchParams.get('qty') || '1')
      const buyMode = searchParams.get('buyMode') || 'unit'
      const buyUnit = searchParams.get('buyUnit')

      if (!productId) {
        router.push(localize(homePath))
        return
      }

      fetch('/api/checkout/intents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        credentials: 'include',
        body: JSON.stringify({
          productId,
          variantId: variantId || null,
          subVariantId: subVariantId || null,
          qty,
          buyMode,
          buyUnit: buyUnit || null,
        }),
      })
        .then(r => (r.ok ? r.json() : Promise.reject()))
        .then(data => {
          if (!data?.intent) {
            router.push(localize(homePath))
            return
          }
          const next = new URLSearchParams(searchParams.toString())
          next.set('intent', data.intent)
          next.delete('buyNow')
          next.delete('price')
          router.replace(localize(`${reviewPath}?${next.toString()}`))
        })
        .catch(() => router.push(localize(homePath)))
    } else if (!intentToken && !cartLoading && cartCount === 0 && !placed.current) {
      router.replace(localize(withCoupon(cartPath, urlCoupon(searchParams), 'cart')))
    }
  }, [cartCount, user, authLoading, cartLoading, router, isBuyNow, intentToken])

  const fetchAddresses = async (preferId?: string) => {
    try {
      const response = await fetch('/api/user/addresses', {
        credentials: 'include',
        headers: { ...portalHeader },
      })
      if (response.ok) {
        const data = await response.json()
        setAddresses(data.addresses || [])

        const chosenId = preferId ?? searchParams.get('addressId')
        if (chosenId) {
          const addr = data.addresses.find((a: any) => a.id === chosenId)
          if (addr) setSelectedAddress(addr)
        } else {
          const defaultAddr = data.addresses.find((a: any) => a.is_default)
          setSelectedAddress(defaultAddr || data.addresses[0] || null)
        }
      }
    } catch {
    } finally {
      setIsLoadingAddresses(false)
    }
  }

  // A fractional quantity is whole yen in a JPY store, as the order takes it; INR keeps the plain product.
  const cartSubtotal = isBuyNow ? (buyNowItem ? roundStoreLine(buyNowItem.price * buyNowItem.qty, prices.currency) : 0) : getCartTotal()

  // Line items for the AI recap — works for both cart and buy-now flows.
  const recapItems = isBuyNow
    ? buyNowItem
      ? [
          {
            name: buyNowItem.variantName
              ? `${buyNowItem.productName} ${buyNowItem.variantName}`
              : buyNowItem.productName,
            category: null,
            brand: buyNowItem.brandName ?? null,
            qty: buyNowItem.qty,
          },
        ]
      : []
    : cartItems.map((it: any) => ({
        name: it.variant?.variant_name
          ? `${it.products?.name} ${it.variant.variant_name}`
          : it.products?.name || 'Item',
        category: null,
        brand: it.products?.brand_name ?? null,
        qty: Number(it.quantity) || 1,
      }))

  const belowMinimum = minOrderAmount > 0 && cartSubtotal > 0 && cartSubtotal < minOrderAmount

  // Digital lines need an address (billing / GST place of supply) but never ship: no quote,
  // serviceability check or delivery date, and online payment only.
  const hasDigital = isBuyNow ? !!rateDigital?.hasDigital : cartItems.some((i: any) => isDigitalLine(i))
  const allDigital = isBuyNow
    ? !!rateDigital?.digitalOnly
    : cartItems.length > 0 && cartItems.every((i: any) => isDigitalLine(i))
  const physicalSubtotal = isBuyNow
    ? cartSubtotal
    : Math.max(0, cartSubtotal - digitalLinesSubtotal(cartItems as any[], gstEnabled))

  // Abroad the route needs the address's country, and a zone may take an address with no postcode.
  const rateCountry = abroad && selectedAddress ? addressCountry(selectedAddress) : ''
  const zoneRefusal = (reason?: ShippingRefusal) =>
    reason === 'weight' ? tzone('tooHeavy') : reason === 'area' ? tzone('areaNotServed') : tzone('countryNotServed')

  // Every change asks again, and only the latest request's answer is kept.
  const rateSeq = useRef(0)
  useEffect(() => {
    const seq = ++rateSeq.current
    const latest = () => seq === rateSeq.current
    const pin = selectedAddress?.postal_code
    if ((!pin && !rateCountry) || cartSubtotal === 0) {
      setShippingCharge(null)
      setShippingMeta(null)
      setShippingError('')
      setIsLoadingShipping(false)
      return
    }
    if (!isBuyNow && allDigital) {
      setShippingCharge(0)
      setShippingMeta(null)
      setShippingError('')
      setServiceable(true)
      setIsLoadingShipping(false)
      return
    }
    setIsLoadingShipping(true)
    setShippingError('')
    // Abroad the order is stored at this address's zone price: the last address's price never stays on screen.
    if (abroad) {
      setShippingCharge(null)
      setShippingMeta(null)
    }
    const items =
      isBuyNow && buyNowItem
        ? [
            {
              productId: buyNowItem.productId,
              variantId: buyNowItem.variantId,
              subVariantId: buyNowItem.subVariantId,
              quantity: buyNowItem.qty,
              buyUnit: buyNowItem.buyUnit,
            },
          ]
        : cartItems
            .filter((i: any) => !isDigitalLine(i))
            .map((i: any) => ({
              productId: i.product_id,
              variantId: i.variant_id || null,
              subVariantId: i.sub_variant_id || null,
              quantity: parseFloat(i.quantity),
              // Abroad a box weighs its pieces; India's rate ignores the unit (shipping-rate weighedLines).
              buyUnit: i.buy_unit || null,
            }))
    fetch('/api/shipping/rate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      // Pass isCod so the quoted rate matches what the order route will charge —
      // Delhivery bills COD shipments differently from prepaid. Without this the
      // page shows the prepaid rate while a COD order is charged the COD rate.
      body: JSON.stringify({
        destinationPin: pin,
        cartItems: items,
        subtotal: physicalSubtotal,
        isCod: paymentMethod === 'cod',
        ...(rateCountry ? { country: rateCountry } : {}),
      }),
    })
      .then(r => r.json())
      .then(data => {
        if (!latest()) return
        if (isBuyNow) setRateDigital({ hasDigital: !!data.hasDigital, digitalOnly: !!data.digitalOnly })
        setServiceable(data.serviceable !== false)
        setNoCourier(data.serviceable === false && data.source === 'no_courier')
        if (data.serviceable === false) {
          setShippingCharge(null)
          setShippingMeta(null)
          setShippingError(rateCountry ? zoneRefusal(data.refusal) : 'Delivery is not available to this pincode.')
        } else if (data.charge != null) {
          setShippingCharge(data.charge)
          setShippingMeta({ source: data.source, freeShippingThreshold: data.freeShippingThreshold })
        } else setShippingError(data.error || 'Unavailable')
      })
      .catch(() => {
        if (latest()) setShippingError('Could not fetch rate')
      })
      .finally(() => {
        if (latest()) setIsLoadingShipping(false)
      })
  }, [selectedAddress?.postal_code, rateCountry, cartSubtotal, physicalSubtotal, allDigital, paymentMethod])
  // Abroad the refusal names the reason, never a pincode.
  const notServiceableText = rateCountry ? shippingError || tzone('countryNotServed') : noCourier ? tpay('noCourier') : t('notServiceable')
  // DAP: a delivery across a customs border may owe import duties on arrival, not in this total.
  const dutyNotice = !!rateCountry && serviceable && !allDigital && crossesCustoms(storeRegion?.country ?? '', rateCountry)

  const fastItems: FastQuoteItem[] =
    isBuyNow && buyNowItem
      ? [{ productId: buyNowItem.productId, variantId: buyNowItem.variantId, subVariantId: buyNowItem.subVariantId, quantity: Number(buyNowItem.qty), buyUnit: buyNowItem.buyUnit }]
      : cartItems
          .filter((i: any) => !isDigitalLine(i))
          .map((i: any) => ({ productId: i.product_id, variantId: i.variant_id || null, subVariantId: i.sub_variant_id || null, quantity: parseFloat(i.quantity), buyUnit: i.buy_unit || null }))
  const fast = useFastDelivery({
    pin: selectedAddress?.postal_code,
    items: fastItems,
    isCod: paymentMethod === 'cod',
    skip: allDigital || !serviceable || shippingCharge == null,
  })
  // What the order is charged for delivery: the fast price once the customer picks it.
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

  const [edd, setEdd] = useState<string | null>(null)
  const [isLoadingEdd, setIsLoadingEdd] = useState(false)

  useEffect(() => {
    const pin = selectedAddress?.postal_code
    if ((!pin && !rateCountry) || allDigital) {
      setEdd(null)
      return
    }
    // Same inputs the order-commit path uses, so the preview equals the stored EDD.
    const physical = cartItems.filter((i: any) => !isDigitalLine(i))
    const extraDays = isBuyNow
      ? (buyNowItem?.extraDeliveryDays ?? 0)
      : Math.max(0, ...physical.map((i: any) => Number(i.products?.extra_delivery_days ?? 0) + Number(i.option_extra_days ?? 0)))
    const handlingDays = isBuyNow
      ? (buyNowItem?.handlingDays ?? 0)
      : Math.max(0, ...physical.map((i: any) => Number(i.products?.handling_days ?? 0)))
    setIsLoadingEdd(true)
    // Abroad the zone that prices the address also dates it, found by its country.
    const where = rateCountry ? `pin=${encodeURIComponent(pin ?? '')}&country=${rateCountry}` : `pin=${pin}`
    fetch(`/api/products/edd?${where}&extraDays=${extraDays}&handlingDays=${handlingDays}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.edd) setEdd(data.edd)
      })
      .catch(() => {})
      .finally(() => setIsLoadingEdd(false))
  }, [
    selectedAddress?.postal_code,
    rateCountry,
    isBuyNow,
    buyNowItem?.extraDeliveryDays,
    buyNowItem?.handlingDays,
    cartItems,
    allDigital,
  ])

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return
    setIsApplyingCoupon(true)
    setCouponError('')
    try {
      const res = await fetch('/api/coupons/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        credentials: 'include',
        body: JSON.stringify({ code: couponCode, subtotal: cartSubtotal }),
      })
      const data = await res.json()
      if (!res.ok) {
        setCouponError(data.error || t('errors.invalidCoupon'))
        setAppliedCoupon(null)
      } else {
        setAppliedCoupon(data)
        setCouponError('')
      }
    } catch {
      setCouponError(t('errors.couponFailed'))
    } finally {
      setIsApplyingCoupon(false)
    }
  }

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null)
    setCouponCode('')
    setCouponError('')
  }

  const discountAmount = appliedCoupon?.discountAmount ?? 0

  useEffect(() => {
    const fromUrl = urlCoupon(searchParams)
    if (!fromUrl || appliedCoupon || cartSubtotal === 0) return
    const code = urlCouponCode(fromUrl)
    if (code) setCouponCode(code)
    fetch('/api/coupons/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...portalHeader },
      credentials: 'include',
      body: JSON.stringify({ ...couponLookup(fromUrl), subtotal: cartSubtotal }),
    })
      .then(async r => ({ ok: r.ok, data: await r.json() }))
      .then(({ ok, data }) => {
        if (ok && data.couponId) setAppliedCoupon(data)
        else if (data?.error) setCouponError(data.error)
      })
      .catch(() => {})
  }, [searchParams, cartSubtotal])

  useEffect(() => {
    if (!isBusiness || !user) return
    if (isBuyNow) {
      if (!buyNowItem) return
      fetch('/api/business/discount-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Portal': 'business' },
        credentials: 'include',
        body: JSON.stringify({
          mode: 'buyNow',
          productId: buyNowItem.productId,
          variantId: buyNowItem.variantId,
          subVariantId: buyNowItem.subVariantId,
          qty: buyNowItem.qty,
          price: buyNowItem.price,
        }),
      })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (d?.businessDiscountAmount != null) setBusinessDiscountAmount(d.businessDiscountAmount)
        })
        .catch(() => {})
    } else {
      if (cartCount === 0) return
      fetch('/api/business/discount-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Portal': 'business' },
        credentials: 'include',
        body: JSON.stringify({ mode: 'cart' }),
      })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (d?.businessDiscountAmount != null) setBusinessDiscountAmount(d.businessDiscountAmount)
        })
        .catch(() => {})
    }
  }, [isBusiness, user, isBuyNow, buyNowItem, cartCount])

  // Services and warranty are charged on top: coupons and free-delivery thresholds count goods only.
  const addonsTotal = isBuyNow ? roundStoreMoney(buyNowAddons.reduce((s, a) => s + Number(a.total || 0), 0), prices.currency) : getAddonsTotal()
  const addonLine = (a: ResolvedAddon) => ({ amount: Number(a.total || 0) })
  const storeTax = useCheckoutTax(
    rateCountry && (allDigital || deliveryCharge != null)
      ? {
          lines: isBuyNow
            ? [{ productId: buyNowItem?.productId, amount: cartSubtotal }, ...buyNowAddons.map(addonLine)]
            : cartItems.flatMap(i => [{ productId: i.product_id, amount: cartLineTotal(i, gstEnabled, prices.currency) }, ...(i.addons ?? []).map(addonLine)]),
          discount: discountAmount,
          business: businessDiscountAmount,
          shipping: deliveryCharge ?? 0,
          country: rateCountry,
          state: selectedAddress?.state,
        }
      : null
  )
  const finalTotal = Math.max(0, cartSubtotal - discountAmount - businessDiscountAmount + (deliveryCharge ?? 0)) + addonsTotal + storeTax.added

  // COD shows only when enabled at BOTH the site level AND for every item; never for B2B.
  const codAvailable =
    !isBusiness &&
    !hasDigital &&
    isCodSiteEnabled &&
    (isBuyNow ? true : cartItems.length > 0 && cartItems.every((item: any) => item.products?.is_cod_allowed !== false))

  // Business buyers can always fall back to manual (contact-for-payment), so B2B never
  // hits the no-payment state. Consumer storefront has no manual option.
  const manualAvailable = isBusiness && !hasDigital
  const bankAvailable = isBankSiteEnabled && !hasDigital
  // PayPal, Wise… (Site Controls → Payments): paid outside the store, so not for digital lines either.
  const manualMethods = isManualSiteEnabled && !hasDigital ? (storeManualMethods ?? []) : []
  const manualKey = manualMethods.map(m => m.id).join(',')
  const chosenManualId = manualMethodIdOf(paymentMethod)
  const chosenManual = chosenManualId ? (manualMethods.find(m => m.id === chosenManualId) ?? null) : null
  const stripeOn = useStripeAvailable(abroad)
  const paypalOn = usePaypalAvailable(abroad)
  const hostedOff = (paymentMethod === 'stripe' && !stripeOn) || (paymentMethod === 'paypal' && !paypalOn)
  const hostedFirst: HostedChoice | null = stripeOn ? 'stripe' : paypalOn ? 'paypal' : null
  const noPaymentMethod = !isRazorpayEnabled && !codAvailable && !bankAvailable && !manualAvailable && !upiEnabled && manualMethods.length === 0 && !hostedFirst
  const isOnlinePay = paymentMethod === 'razorpay' || paymentMethod === 'upi' || isHosted(paymentMethod)

  // Reset payment method if the selected option becomes unavailable; UPI is the default while untouched.
  useEffect(() => {
    const offline = codAvailable ? 'cod' : bankAvailable ? 'bank_transfer' : manualAvailable ? 'manual' : manualMethods[0] ? manualChoice(manualMethods[0].id) : null
    const fallback = upiEnabled ? 'upi' : isRazorpayEnabled ? 'razorpay' : (hostedFirst ?? offline)
    if (hostedOff) {
      setPaymentMethod(hostedFirst ?? offline ?? 'cod')
    } else if (paymentMethod === 'upi' && !upiEnabled) {
      setPaymentMethod(isRazorpayEnabled ? 'razorpay' : (offline ?? 'upi'))
    } else if (paymentMethod === 'razorpay' && !isRazorpayEnabled) {
      setPaymentMethod(fallback ?? 'razorpay')
    } else if (paymentMethod === 'cod' && !codAvailable) {
      setPaymentMethod(fallback ?? 'cod')
    } else if (paymentMethod === 'bank_transfer' && !bankAvailable) {
      setPaymentMethod(fallback ?? 'bank_transfer')
    } else if (paymentMethod === 'manual' && !manualAvailable) {
      setPaymentMethod(fallback ?? 'manual')
    } else if (chosenManualId && !chosenManual) {
      setPaymentMethod(fallback ?? paymentMethod)
    } else if (upiEnabled && paymentMethod !== 'upi' && !payTouched.current) {
      setPaymentMethod('upi')
    } else if (hostedFirst && !upiEnabled && !isRazorpayEnabled && !isHosted(paymentMethod) && !payTouched.current) {
      setPaymentMethod(hostedFirst)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codAvailable, bankAvailable, isRazorpayEnabled, manualAvailable, upiEnabled, manualKey, stripeOn, paypalOn])

  // Start errors surface as toasts; the manual dialog shows its own confirm errors.
  useEffect(() => {
    if (upi.error && !upi.manual) {
      showToast(upi.error, 'error')
      upi.clearError()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upi.error, upi.manual])

  // Load Razorpay script when razorpay payment method is selected
  useEffect(() => {
    if (!isRazorpayEnabled) return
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
    script.onerror = () => setSubmitError(t('errors.gatewayLoad'))
    document.body.appendChild(script)
  }, [paymentMethod, razorpayLoaded])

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
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify({ razorpay_order_id, razorpay_payment_id, razorpay_signature, ...payload }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || t('errors.verificationFailed'))
      try {
        sessionStorage.removeItem(storageKey)
      } catch {}
      clearCart()
      showToast(t('paymentSuccessful'), 'success')
      window.location.href = localize(`${ordersPath}/${data.order.id}`)
    } catch (err: any) {
      const msg = razorpay_payment_id
        ? t('errors.receivedNotConfirmed', { id: razorpay_payment_id })
        : err?.message || t('errors.verificationFailedContact')
      setSubmitError(msg)
      setIsSubmitting(false)
    }
  }

  const initiateRazorpayPayment = async (payload: { orderId?: string; draftToken?: string }) => {
    try {
      const rzpResponse = await fetch('/api/razorpay/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify(payload),
      })
      const rzpData = await rzpResponse.json()
      if (!rzpResponse.ok) throw new Error(rzpData.error || 'Failed to initiate payment')

      // Bank transfer inside Razorpay: closing its window leads to the pending screen.
      const offerBank = isRzpBankEnabled && !hasDigital
      let bank: ReturnType<typeof watchBankTransfer> | undefined
      const awaitTransfer = (orderId: string) => {
        clearCart()
        window.location.href = isBusiness ? bp(`/business/pay/bank/${orderId}`) : localize(`/pay/bank/${orderId}`)
      }

      const options = {
        key: rzpData.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: rzpData.amount,
        currency: rzpData.currency,
        name: storeName,
        description: tpay('razorpayDescription'),
        order_id: rzpData.razorpayOrderId,
        handler: async function (response: any) {
          if (payload.draftToken) {
            try {
              sessionStorage.setItem(
                storageKey,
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
          razorpayCleanup.current?.()
          razorpayCleanup.current = null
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
          name: selectedAddress?.full_name || '',
          email: user?.email || '',
          contact: selectedAddress?.phone || '',
        },
        theme: { color: '#f97316' },
        // UPI has its own section on this page; keep it out of Checkout.
        config: razorpayDisplayConfig({ hideUpi: upiEnabled, hideBankTransfer: !offerBank }),
        redirect: false,
        callback_url: `${window.location.origin}${callbackPath}`,
        modal: {
          ondismiss: function () {
            razorpayOpen.current = false
            razorpayCleanup.current?.()
            razorpayCleanup.current = null
            try {
              sessionStorage.removeItem(storageKey)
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
            showToast(t('paymentCancelled'), 'info')
          },
        },
      }

      const rzp = new (window as any).Razorpay(options)
      if (offerBank) bank = watchBankTransfer(rzp, { razorpayOrderId: rzpData.razorpayOrderId, ...payload }, portalHeader)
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
          window.location.href = localize(`${ordersPath}/${payload.orderId}`)
        } else {
          setSubmitError(response.error?.description || t('errors.paymentFailed'))
          setIsSubmitting(false)
        }
      })

      razorpayOpen.current = true
      if (payload.draftToken) {
        try {
          sessionStorage.setItem(
            storageKey,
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
        window.location.href = localize(`${ordersPath}/${payload.orderId}`)
      } else {
        const initiateFailed = err?.message === 'Failed to initiate payment'
        setSubmitError(initiateFailed ? t('errors.initiateFailed') : err?.message || t('errors.startFailed'))
        setIsSubmitting(false)
      }
    }
  }

  const handleCancelPreviousOrder = async () => {
    if (!existingOrder) return
    setIsCancellingPrevious(true)
    try {
      const response = await fetch(`/api/orders/${existingOrder.id}/cancel`, {
        method: 'POST',
        credentials: 'include',
        headers: { ...portalHeader },
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || t('errors.cancelFailed'))
      setExistingOrder(null)
      setSubmitError('')
      showToast(t('previousCancelled'), 'success')
    } catch (err: any) {
      setSubmitError(err.message)
    } finally {
      setIsCancellingPrevious(false)
    }
  }

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')

    if (!selectedAddress) {
      showToast(t('selectDeliveryAddress'), 'warning')
      return
    }
    if (belowMinimum) {
      const gap = minOrderAmount - cartSubtotal
      showToast(
        prices.rupees
          ? t('minOrderToast', { min: String(minOrderAmount), more: two(gap) })
          : tamount('minOrderToast', { min: prices.money(minOrderAmount), more: prices.money(gap) }),
        'warning',
      )
      return
    }
    if (!serviceable) {
      showToast(notServiceableText, 'warning')
      return
    }
    if (
      noPaymentMethod ||
      (paymentMethod === 'upi' && !upiEnabled) ||
      (paymentMethod === 'razorpay' && !isRazorpayEnabled) ||
      (paymentMethod === 'cod' && !codAvailable) ||
      (paymentMethod === 'bank_transfer' && !bankAvailable) ||
      (paymentMethod === 'manual' && !manualAvailable) ||
      (chosenManualId != null && !chosenManual)
    ) {
      showToast(t('noPaymentMethod'), 'warning')
      return
    }

    setIsSubmitting(true)

    try {
      if (isOnlinePay) {
        const draftBody: any = {
          mode: isBuyNow ? 'buyNow' : 'cart',
          addressId: selectedAddress.id,
          notes,
          couponId: appliedCoupon?.couponId || null,
          deliverySpeed,
          ...(isBusiness && { portal: 'business' }),
        }
        if (isBuyNow && !intentToken) {
          setSubmitError(t('errors.sessionExpired'))
          setIsSubmitting(false)
          return
        }
        if (intentToken) {
          draftBody.intent = intentToken
        }

        const draftRes = await fetch('/api/orders/draft', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...portalHeader },
          body: JSON.stringify(draftBody),
        })
        const draftData = await draftRes.json()

        if (draftRes.status === 409 && draftData.sameDayUnavailable) {
          fast.reset()
          setSubmitError(draftData.error)
          setIsSubmitting(false)
          return
        }
        if (draftRes.status === 409 && draftData.existingOrderId) {
          setExistingOrder({ id: draftData.existingOrderId, orderNumber: draftData.existingOrderNumber })
          setSubmitError(draftData.error)
          setIsSubmitting(false)
          return
        }
        if (draftData.code === 'CART_CHANGED') void refreshCart()
        if (!draftRes.ok) throw new Error(draftData.error || t('errors.startFailed'))

        if (paymentMethod === 'upi') {
          // PhonePe leaves the page; manual opens the UTR dialog (the draft commits on confirm).
          const started = await upi.start({ purpose: 'order_draft', draftToken: draftData.draftToken })
          if (!started || started.mode === 'manual') setIsSubmitting(false)
          return
        }
        if (isHosted(paymentMethod)) {
          // The shopper leaves for Stripe's or PayPal's page; the order is made once the company confirms the payment.
          const failed = await (paymentMethod === 'stripe' ? openStripeCheckout : openPaypalCheckout)({
            draftToken: draftData.draftToken,
            ordersPath: localize(ordersPath),
            cancelPath: `${window.location.pathname}${window.location.search}`,
            locale: document.documentElement.lang || undefined,
            headers: portalHeader,
          })
          if (failed !== null) {
            setSubmitError(failed || t('errors.startFailed'))
            setIsSubmitting(false)
          }
          return
        }
        await initiateRazorpayPayment({ draftToken: draftData.draftToken })
        return
      }

      // COD, bank transfer and manual are placed unpaid; online methods are handled above.
      const endpoint = isBuyNow ? '/api/orders/create-direct' : '/api/orders/create'
      const body: any = {
        shippingAddress: {
          fullName: selectedAddress.full_name,
          addressLine1: selectedAddress.address_line1,
          addressLine2: selectedAddress.address_line2,
          landmark: selectedAddress.landmark,
          city: selectedAddress.city,
          state: selectedAddress.state,
          postalCode: selectedAddress.postal_code,
          country: selectedAddress.country,
          phone: selectedAddress.phone,
        },
        notes,
        paymentMethod: chosenManual ? 'manual_method' : paymentMethod,
        manualMethodId: chosenManual?.id ?? null,
        couponId: appliedCoupon?.couponId || null,
        discountAmount: (appliedCoupon?.discountAmount || 0) + businessDiscountAmount,
        shippingAmount: deliveryCharge ?? 0,
        deliverySpeed,
      }

      if (isBuyNow && !intentToken) {
        setSubmitError(t('errors.sessionExpired'))
        setIsSubmitting(false)
        return
      }
      if (intentToken) {
        body.intent = intentToken
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify(body),
      })
      const data = await response.json()

      if (response.status === 409 && data.sameDayUnavailable) {
        fast.reset()
        setSubmitError(data.error)
        setIsSubmitting(false)
        return
      }
      if (response.status === 409 && data.existingOrderId) {
        setExistingOrder({ id: data.existingOrderId, orderNumber: data.existingOrderNumber })
        setSubmitError(data.error)
        setIsSubmitting(false)
        return
      }
      if (data.code === 'CART_CHANGED') void refreshCart()
      if (!response.ok) throw new Error(data.error || t('errors.createFailed'))

      placed.current = true
      if (!isBuyNow) clearCart()
      if (paymentMethod === 'bank_transfer') router.push(isBusiness ? bp(`/business/pay/bank/${data.order.id}`) : localize(`/pay/bank/${data.order.id}`))
      else if (chosenManual) router.push(isBusiness ? bp(`/business/pay/manual/${data.order.id}`) : localize(`/pay/manual/${data.order.id}`))
      else router.push(localize(`${ordersPath}/${data.order.id}`))
    } catch (err: any) {
      setSubmitError(err.message)
      setIsSubmitting(false)
    }
  }

  if (pendingVerify) {
    return (
      <div className="min-h-screen bg-surface px-4 py-8 flex items-center justify-center">
        <div className="ui-card max-w-md w-full bg-surface-elevated rounded-xl border border-border-default p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-accent-100 dark:bg-accent-900/30 flex items-center justify-center mx-auto">
            <svg className="w-6 h-6 text-accent-500 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
            </svg>
          </div>
          <h2 className="ui-heading text-lg font-semibold text-foreground">{t('confirmingTitle')}</h2>
          <p className="text-sm text-foreground-secondary">
            {t('confirmingBody')}
          </p>
          {submitError && (
            <div className="ui-card text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 rounded-lg px-4 py-3">
              {submitError}
            </div>
          )}
        </div>
      </div>
    )
  }

  if (authLoading || cartLoading || (intentToken && isBuyNow && !buyNowItem)) return <CheckoutReviewSkeleton />

  if (!user) return null
  if (!intentToken && !isBuyNow && cartCount === 0) return null

  const tax = isBuyNow ? 0 : getCartTax()

  return (
    <div className="bg-surface min-h-screen py-4 sm:py-6 lg:py-8">
      <div className="container mx-auto px-4">
        <div className="mb-4 sm:mb-6 lg:mb-8">
          <h1 className="ui-heading text-3xl font-bold text-foreground">{t('title')}</h1>
          <p className="text-foreground-secondary mt-2">{t('subtitle')}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 lg:gap-8">
          <div className="lg:col-span-2 space-y-6 max-md:space-y-4">
            {/* AI cart recap (silent until the store AI answers) */}
            <CheckoutRecapSummary items={recapItems} total={cartSubtotal} />
            {/* Delivery Address */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <div className="flex justify-between items-center gap-3 mb-4">
                <h2 className="ui-heading text-xl font-bold text-foreground">{t('deliveryAddress')}</h2>
                <button
                  onClick={() => setShowAddressModal(true)}
                  className="relative hit-44 shrink-0 text-accent-600 dark:text-accent-400 hover:text-accent-700 text-sm font-medium"
                >
                  {ta('addNewButton')}
                </button>
              </div>

              {isLoadingAddresses ? (
                <div className="space-y-3">
                  {[1, 2].map(i => (
                    <div key={i} className="ui-card sk h-20 bg-surface rounded-lg border border-border-default" />
                  ))}
                </div>
              ) : addresses.length === 0 ? (
                <div className="text-center py-8">
                  <svg
                    className="w-16 h-16 text-foreground-muted mx-auto mb-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1}
                      d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                  </svg>
                  <p className="text-foreground-secondary mb-4">{t('noAddresses')}</p>
                  <button
                    onClick={() => setShowAddressModal(true)}
                    className="ui-btn inline-block bg-accent-500 hover:bg-accent-600 text-white px-6 py-2 max-md:py-1.5 max-md:min-h-control rounded-lg font-medium"
                  >
                    {t('addDeliveryAddress')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {addresses.map(address => (
                    <label
                      key={address.id}
                      className={`flex items-start gap-4 p-4 border-2 rounded-lg cursor-pointer transition-all ${
                        selectedAddress?.id === address.id
                          ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/30'
                          : 'border-border-default hover:border-border-secondary'
                      }`}
                    >
                      <input
                        type="radio"
                        name="address"
                        checked={selectedAddress?.id === address.id}
                        onChange={() => setSelectedAddress(address)}
                        className="mt-1 w-4 h-4 shrink-0 text-accent-600 focus:ring-accent-500"
                      />
                      <div className="flex-1 min-w-0 break-words">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-semibold text-foreground">{address.full_name}</span>
                          {address.is_default && (
                            <span className="ui-badge text-xs bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300 px-2 py-0.5 rounded">
                              {ta('defaultTag')}
                            </span>
                          )}
                          <span className="ui-badge text-xs bg-surface-secondary text-foreground-secondary px-2 py-0.5 rounded capitalize">
                            {/* i18n-keys: ui.address.typeTag.* */}
                            {ta.has(`typeTag.${address.address_type}`) ? ta(`typeTag.${address.address_type}`) : address.address_type}
                          </span>
                        </div>
                        <p className="text-foreground-secondary text-sm">
                          <bdi>
                            {address.address_line1}
                            {address.address_line2 && `, ${address.address_line2}`}
                          </bdi>
                        </p>
                        {address.landmark && (
                          <p className="text-foreground-secondary text-sm">{ta('landmarkLine', { landmark: address.landmark })}</p>
                        )}
                        <p className="text-foreground-secondary text-sm">
                          <bdi>
                            {addressCountry(address) === 'IN' ? (
                              <>
                                {address.city}, {address.state} {address.postal_code}
                              </>
                            ) : (
                              localityLine(address)
                            )}
                          </bdi>
                        </p>
                        {addressCountry(address) !== 'IN' && <p className="text-foreground-secondary text-sm">{countryLine(address, locale)}</p>}
                        {address.phone && <p className="text-foreground-secondary text-sm mt-1">{ta('phoneLine', { phone: ltrText(address.phone, locale) })}</p>}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Order Items */}
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <h2 className="ui-heading text-xl font-bold text-foreground mb-6">
                {isBuyNow ? t('item') : t('orderItems', { count: cartCount })}
              </h2>

              <div className="space-y-4">
                {isBuyNow && !buyNowItem ? (
                  <div className="flex gap-4 pb-4">
                    <div className="ui-media w-20 h-20 bg-surface rounded-lg animate-pulse border border-border-default flex-shrink-0" />
                    <div className="flex-1 space-y-2 pt-1">
                      <div className="h-4 bg-surface rounded animate-pulse w-3/4" />
                      <div className="h-3 bg-surface rounded animate-pulse w-1/2" />
                      <div className="h-3 bg-surface rounded animate-pulse w-1/3" />
                    </div>
                  </div>
                ) : isBuyNow && buyNowItem ? (
                  <div className="flex gap-4 pb-4">
                    <div className="ui-media w-20 h-20 bg-surface-elevated rounded-lg overflow-hidden flex-shrink-0 border border-border-default">
                      {buyNowItem.imageUrl ? (
                        <ImgWithSkeleton
                          src={buyNowItem.imageUrl}
                          alt={buyNowItem.productName}
                          className="w-full h-full object-cover rounded-lg"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <svg
                            className="w-10 h-10 text-foreground-muted"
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
                    </div>
                    <div className="flex-1">
                      <h3 className="ui-heading font-semibold text-foreground">{buyNowItem.productName}</h3>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        {buyNowItem.brandName && (
                          <span className="ui-badge text-[11px] px-1.5 py-0.5 rounded-full bg-surface-secondary text-foreground-secondary border border-border-default">
                            {buyNowItem.brandName}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {buyNowItem.variantName && (
                          <span className="ui-badge inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700">
                            <bdi>{buyNowItem.variantName}</bdi>
                          </span>
                        )}
                        {buyNowItem.subVariantName && (
                          <span className="ui-badge inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-surface-secondary text-foreground-secondary border border-border-default">
                            <bdi>{buyNowItem.subVariantName}</bdi>
                          </span>
                        )}
                      </div>
                      <LineDeliveryNote days={buyNowItem.optionExtraDays} charge={buyNowItem.optionExtraCharge} />
                      <AddonLineList addons={buyNowAddons} />
                      {(() => {
                        const isFractional =
                          (buyNowItem.buyMode && buyNowItem.buyMode !== 'unit') ||
                          !!(buyNowItem.buyUnit && buyNowItem.buyUnit !== 'unit')
                        const effectiveQty = isFractional ? buyNowItem.qty : Math.round(buyNowItem.qty)
                        const lineTotal = roundStoreLine(buyNowItem.price * effectiveQty, prices.currency)
                        const displayUnit =
                          buyNowItem.buyUnit && buyNowItem.buyUnit !== 'unit'
                            ? buyNowItem.buyUnit
                            : buyNowItem.buyMode !== 'unit'
                              ? buyNowItem.buyMode
                              : null
                        return (
                          <div className="mt-2">
                            <p className="text-sm text-foreground-secondary">
                              {prices.money(buyNowItem.price)}{' '}
                              ×{' '}
                              {isFractional ? (
                                <>
                                  {Number(Number(buyNowItem.qty).toFixed(6)).toString()}
                                  {displayUnit ? (
                                    <>
                                      {' '}
                                      <UnitLabel label={displayUnit} />
                                    </>
                                  ) : (
                                    ''
                                  )}
                                </>
                              ) : (
                                effectiveQty
                              )}
                              {buyNowItem.mrp != null && buyNowItem.mrp > buyNowItem.price && (
                                <>
                                  {' '}
                                  <span className="line-through text-foreground-muted">
                                    {prices.money(buyNowItem.mrp)}
                                  </span>{' '}
                                  <span className="text-accent-600 dark:text-accent-400 font-semibold">
                                    {t('percentOff', { percent: mrpDiscountPct(buyNowItem.mrp, buyNowItem.price) })}
                                  </span>
                                </>
                              )}
                            </p>
                            {!isBusiness && buyNowItem.mrp != null && buyNowItem.mrp > buyNowItem.price && <PriorPriceNote prior={buyNowItem.prior} />}
                            <p className="text-sm font-semibold text-foreground mt-0.5">
                              {prices.money(lineTotal)}
                            </p>
                          </div>
                        )
                      })()}
                      {gstEnabled &&
                        buyNowItem.gstPercentage != null &&
                        buyNowItem.gstPercentage > 0 &&
                        (() => {
                          const isFractional =
                            (buyNowItem.buyMode && buyNowItem.buyMode !== 'unit') ||
                            !!(buyNowItem.buyUnit && buyNowItem.buyUnit !== 'unit')
                          const lineTotal =
                            buyNowItem.price * (isFractional ? buyNowItem.qty : Math.round(buyNowItem.qty))
                          const gst = lineTotal - lineTotal / (1 + buyNowItem.gstPercentage / 100)
                          return (
                            <p className="text-[11px] text-foreground-muted mt-0.5">
                              {prices.rupees
                                ? t('inclGst', { amount: two(gst), rate: String(buyNowItem.gstPercentage) })
                                : tamount('inclGst', { amount: prices.money(gst), rate: String(buyNowItem.gstPercentage) })}
                            </p>
                          )
                        })()}
                    </div>
                  </div>
                ) : (
                  cartItems.map(item => {
                    const primaryImage =
                      item.products.product_images?.find((img: any) => img.is_primary) ||
                      item.products.product_images?.[0]
                    const isCustomQty = item.buy_mode && item.buy_mode !== 'unit'
                    // GST off: the ex-GST price times the unit's factor, as the order charges it.
                    const price = !gstEnabled
                      ? cartLineUnitPrice(item, false, prices.currency)
                      : isCustomQty
                        ? item.price_at_addition
                        : (item.sub_variant?.price ?? item.variant?.price ?? item.products.base_price)
                    const effectiveQty = isCustomQty ? Number(item.quantity) : Math.round(Number(item.quantity))
                    const itemTotal = roundStoreLine(price * effectiveQty, prices.currency)
                    const mrp = item.sub_variant?.mrp ?? item.variant?.mrp ?? item.products.mrp ?? null
                    const showMrp = mrp !== null && Number(mrp) > Number(price)
                    const discountPct = showMrp ? mrpDiscountPct(Number(mrp), Number(price)) : 0
                    const prior = showMrp && !isBusiness && item.prior_price !== undefined ? shownPrior(item.prior_price, gstEnabled, Number(price)) : undefined
                    const gstRate = Number(item.products.gst_percentage || 0)
                    const itemGst = gstRate > 0 ? itemTotal - itemTotal / (1 + gstRate / 100) : 0
                    const unitLabel =
                      item.cart_item_unit?.display_label ?? item.cart_item_unit?.unit ?? item.buy_unit ?? null
                    const showUnitLabel = !!item.buy_unit && item.buy_unit !== 'unit'

                    return (
                      <div key={item.id} className="flex gap-4 pb-4 border-b border-border-default last:border-b-0">
                        <div className="ui-media w-20 h-20 bg-surface-elevated rounded-lg overflow-hidden flex-shrink-0 border border-border-default">
                          {primaryImage ? (
                            <ImgWithSkeleton
                              src={primaryImage.thumbnail_url || primaryImage.image_url}
                              alt={item.products.name}
                              blurhash={primaryImage.blurhash}
                              className="w-full h-full object-cover rounded-lg"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <svg
                                className="w-10 h-10 text-foreground-muted"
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
                        </div>
                        <div className="flex-1">
                          <h3 className="ui-heading font-semibold text-foreground">{item.products.name}</h3>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            {item.products.brand_name && (
                              <span className="ui-badge text-[11px] px-1.5 py-0.5 rounded-full bg-surface-secondary text-foreground-secondary border border-border-default">
                                {item.products.brand_name}
                              </span>
                            )}
                            <ProductWarningBadges
                              fragile={item.products?.fragile}
                              hazardous={item.products?.hazardous}
                              flammable={item.products?.flammable}
                              size="xs"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {item.variant && (
                              <span className="ui-badge inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700">
                                <bdi>{item.variant.variant_name}</bdi>
                              </span>
                            )}
                            {item.sub_variant && (
                              <span className="ui-badge inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-surface-secondary text-foreground-secondary border border-border-default">
                                <bdi>{item.sub_variant.sub_variant_name}</bdi>
                              </span>
                            )}
                          </div>
                          <LineDeliveryNote days={item.option_extra_days} charge={item.option_extra_charge} />
                          <AddonLineList addons={item.addons} />
                          <div className="mt-2">
                            <p className="text-sm text-foreground-secondary">
                              {prices.money(price)}
                              {isCustomQty ? (
                                <>
                                  {' '}
                                  / <UnitLabel label={unitLabel ?? item.buy_unit} />
                                </>
                              ) : showUnitLabel ? (
                                <>
                                  {' '}
                                  / <UnitLabel label={unitLabel} />
                                </>
                              ) : (
                                ''
                              )}{' '}
                              ×{' '}
                              {isCustomQty ? (
                                <>
                                  {Number(Number(item.quantity).toFixed(6)).toString()}
                                  {unitLabel || item.buy_unit ? (
                                    <>
                                      {' '}
                                      <UnitLabel label={unitLabel ?? item.buy_unit} />
                                    </>
                                  ) : (
                                    ''
                                  )}
                                </>
                              ) : (
                                <>
                                  {effectiveQty}
                                  {showUnitLabel ? (
                                    <>
                                      {' '}
                                      <UnitLabel label={unitLabel} />
                                    </>
                                  ) : (
                                    ''
                                  )}
                                </>
                              )}
                              {showMrp && (
                                <>
                                  {' '}
                                  <span className="line-through text-foreground-muted">
                                    {prices.money(Number(mrp))}
                                  </span>{' '}
                                  <span className="text-accent-600 dark:text-accent-400 font-semibold">
                                    {t('percentOff', { percent: discountPct })}
                                  </span>
                                </>
                              )}
                            </p>
                            <PriorPriceNote prior={prior} />
                            <p className="text-sm font-semibold text-foreground mt-0.5">
                              {prices.money(itemTotal)}
                            </p>
                          </div>
                          {gstRate > 0 && (
                            <p className="text-[11px] text-foreground-muted mt-0.5">
                              {prices.rupees
                                ? t('inclGst', { amount: two(itemGst), rate: String(gstRate) })
                                : tamount('inclGst', { amount: prices.money(itemGst), rate: String(gstRate) })}
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {!isBuyNow && (
                <LocaleLink
                  href={cartPath}
                  className="block max-md:relative max-md:hit-44 text-center text-accent-600 dark:text-accent-400 hover:text-accent-700 font-medium mt-4"
                >
                  <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {t('modifyCart')}
                </LocaleLink>
              )}
            </div>

            {/* Expected Delivery Date */}
            <div className="ui-card bg-surface-elevated rounded-lg border border-border-default p-4 sm:p-6">
              <div className="flex items-start gap-4">
                <svg
                  className="w-8 h-8 text-accent-500 flex-shrink-0 mt-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10l2.293 2.293a1 1 0 001.414 0L9 16h4zm0 0l1-4 3 1 1 3M13 6h5l3 4v6h-2"
                  />
                </svg>
                <div className="flex-1">
                  {allDigital ? (
                    <>
                      <p className="text-sm text-foreground-secondary">{t('delivery')}</p>
                      <p className="text-lg font-semibold text-foreground">{t('deliveredToVault')}</p>
                      <p className="text-sm text-foreground-muted">{t('availableAfterPayment')}</p>
                    </>
                  ) : !selectedAddress ? (
                    <p className="text-sm text-foreground-muted">
                      {t('selectAddressForDate')}
                    </p>
                  ) : isLoadingEdd ? (
                    <div className="h-5 w-48 bg-border-default rounded animate-pulse" />
                  ) : edd && serviceable ? (
                    <>
                      <p className="text-sm text-foreground-secondary">{t('expectedDelivery')}</p>
                      <p className="text-lg font-semibold text-foreground">
                        {formatDate(`${edd}T00:00:00Z`, locale, { weekday: 'long', day: 'numeric', month: 'long' }, 'UTC')}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-foreground-muted">{abroad ? t('abroad.dateUnavailable') : t('dateUnavailable')}</p>
                  )}
                  {!allDigital && selectedAddress && fast.quote && shippingCharge != null && (
                    <DeliverySpeedPicker
                      quote={fast.quote}
                      chosen={fast.chosen}
                      onChoose={fast.choose}
                      disabled={isSubmitting}
                      standardPrice={shippingCharge === 0 ? t('free') : prices.money(shippingCharge)}
                      standardHint={edd ? formatDate(`${edd}T00:00:00Z`, locale, { weekday: 'short', day: 'numeric', month: 'short' }, 'UTC') : null}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Delivery Promise */}
            <div
              className={`ui-card bg-surface-elevated rounded-lg border border-border-default p-4 sm:p-6 ${allDigital ? 'hidden' : ''}`}
            >
              <div className="flex items-start gap-4">
                <svg
                  className="w-8 h-8 text-accent-500 flex-shrink-0 mt-0.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={1.5}
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
                <div>
                  <h3 className="ui-heading font-semibold text-foreground mb-2">{t('promise.title')}</h3>
                  <ul className="space-y-1.5 text-sm text-foreground-secondary">
                    {/* No store sets a dispatch time; only India's stores keep this line. */}
                    {!abroad && (
                      <li className="flex items-center gap-2">
                        <svg className="w-4 h-4 text-green-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                        {t('promise.sameDay')}
                      </li>
                    )}
                    <li className="flex items-center gap-2">
                      <svg className="w-4 h-4 text-green-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                      {/* i18n-keys: ui.checkoutReview.promise.tracked.* */}
                      {t(`promise.tracked.${updatesVia}`)}
                    </li>
                    <li className="flex items-center gap-2">
                      <svg className="w-4 h-4 text-green-500 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                      {t('promise.packaging')}
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1 lg:self-start lg:sticky lg:top-24">
            <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6">
              <h2 className="ui-heading text-xl font-bold text-foreground mb-6">{t('summary')}</h2>

              <div className="space-y-3 mb-6">
                <div className="flex justify-between text-foreground-secondary">
                  <span>{isBuyNow ? t('subtotal') : t('subtotalCount', { count: cartCount })}</span>
                  <span>
                    {prices.money(cartSubtotal)}
                  </span>
                </div>
                {!isBuyNow && gstEnabled && (
                  <div className="flex justify-between text-foreground-muted text-sm">
                    <span>{t('inclGstLabel')}</span>
                    <span>{prices.money(tax)}</span>
                  </div>
                )}
                {appliedCoupon && (
                  <div className="flex justify-between text-green-600 dark:text-green-400 text-sm font-medium">
                    <span>{t('couponLine', { code: appliedCoupon.code })}</span>
                    <span>
                      −{prices.money(appliedCoupon.discountAmount)}
                    </span>
                  </div>
                )}
                {businessDiscountAmount > 0 && (
                  <div className="flex justify-between text-green-600 dark:text-green-400 text-sm font-medium">
                    <span>{t('businessDiscount')}</span>
                    <span>
                      −{prices.money(businessDiscountAmount)}
                    </span>
                  </div>
                )}
                {addonsTotal > 0 && (
                  <div className="flex justify-between text-foreground-secondary">
                    <span>{taddons('summary')}</span>
                    <span>{prices.money(addonsTotal)}</span>
                  </div>
                )}
                <div className="flex justify-between text-foreground-secondary">
                  <span>{t('deliveryCharges')}</span>
                  {allDigital ? (
                    <span className="font-medium text-green-600 dark:text-green-400">{t('deliveredToVault')}</span>
                  ) : isLoadingShipping ? (
                    <span className="text-foreground-muted text-sm animate-pulse">{t('calculating')}</span>
                  ) : shippingError ? (
                    <span className="text-yellow-600 dark:text-yellow-400 text-sm">{t('unavailable')}</span>
                  ) : deliveryCharge != null ? (
                    deliveryCharge === 0 ? (
                      <span className="font-medium text-green-600 dark:text-green-400">{t('free')}</span>
                    ) : (
                      <span className="font-medium">
                        {prices.money(deliveryCharge)}
                      </span>
                    )
                  ) : (
                    <span className="text-foreground-muted text-sm">{t('selectAddress')}</span>
                  )}
                </div>
                {!allDigital && !isLoadingShipping && !shippingError && !!deliveryCharge && (
                  <OptionChargeNote amount={optionCharge} className="text-xs text-foreground-muted -mt-1" />
                )}
                {deliveryCharge === 0 && shippingMeta && (
                  <>
                    {shippingMeta.source === 'free_threshold' && shippingMeta.freeShippingThreshold && (
                      <div className="text-xs text-green-600 dark:text-green-400 -mt-1">
                        {prices.rupees
                          ? t('freeAbove', { amount: prices.number(shippingMeta.freeShippingThreshold) })
                          : tamount('freeAbove', { amount: prices.plain(shippingMeta.freeShippingThreshold) })}
                      </div>
                    )}
                    {shippingMeta.source === 'admin_disabled' && (
                      <div className="text-xs text-green-600 dark:text-green-400 -mt-1">
                        {t('freeAlways')}
                      </div>
                    )}
                  </>
                )}
                {dutyNotice && (
                  <div className="ui-card rounded-lg border border-border-default px-3 py-2 text-xs text-foreground-secondary">
                    <p className="font-medium text-foreground">{tzone('dutyTitle')}</p>
                    <p className="mt-0.5">{tzone('dutyBody')}</p>
                  </div>
                )}
                <TaxRows tax={storeTax} place="above" />
                <div className="border-t border-border-default pt-3">
                  <div className="flex justify-between text-xl font-bold text-foreground">
                    <span>{t('total')}</span>
                    <span>
                      {prices.money(finalTotal)}
                    </span>
                  </div>
                  <TaxRows tax={storeTax} place="below" />
                  {gstEnabled && <p className="text-xs text-foreground-muted mt-1">{t('inclusiveTaxes')}</p>}
                </div>
              </div>

              {/* Coupon */}
              <div className="mb-6">
                {appliedCoupon ? (
                  <div className="ui-card flex items-center justify-between bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg px-3 py-2">
                    <div>
                      <span className="text-sm font-semibold text-green-700 dark:text-green-400">
                        {appliedCoupon.code}
                      </span>
                      {appliedCoupon.description && (
                        <p className="text-xs text-green-600 dark:text-green-500">{appliedCoupon.description}</p>
                      )}
                    </div>
                    <button
                      onClick={handleRemoveCoupon}
                      className="relative hit-44 shrink-0 text-xs text-red-500 hover:text-red-600 font-medium ms-3"
                    >
                      {tc('actions.remove')}
                    </button>
                  </div>
                ) : (
                  <div>
                    <CouponHintBanner />
                    <label className="block text-sm font-medium text-foreground-secondary mb-1.5">{t('haveCoupon')}</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponCode}
                        onChange={e => {
                          setCouponCode(e.target.value.toUpperCase())
                          setCouponError('')
                        }}
                        onKeyDown={e => e.key === 'Enter' && handleApplyCoupon()}
                        placeholder={t('enterCode')}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        enterKeyHint="go"
                        className="ui-input min-w-0 flex-1 min-h-control md:min-h-0 px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      />
                      <button
                        onClick={handleApplyCoupon}
                        disabled={isApplyingCoupon || !couponCode.trim()}
                        className="ui-btn shrink-0 min-h-control md:min-h-0 px-4 py-2 bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isApplyingCoupon ? '...' : t('apply')}
                      </button>
                    </div>
                    {couponError && <p className="text-xs text-red-500 mt-1">{couponError}</p>}
                  </div>
                )}
              </div>

              {belowMinimum && (
                <p className="text-xs text-red-500 mb-3 text-center font-medium">
                  {prices.rupees
                    ? t('minOrderNote', { min: String(minOrderAmount), more: two(minOrderAmount - cartSubtotal) })
                    : tamount('minOrderNote', { min: prices.money(minOrderAmount), more: prices.money(minOrderAmount - cartSubtotal) })}
                </p>
              )}

              {/* Order Notes */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-foreground-secondary mb-1.5">
                  {t('notesLabel')}
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="ui-input w-full px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('notesPlaceholder')}
                />
              </div>

              {/* Payment Method */}
              <div className="mb-4 space-y-2">
                <p className="text-sm font-medium text-foreground-secondary">{t('paymentMethod')}</p>
                {stripeOn && (
                  <StripePayRow
                    compact
                    checked={paymentMethod === 'stripe'}
                    onSelect={() => {
                      payTouched.current = true
                      setPaymentMethod('stripe')
                    }}
                  />
                )}
                {paypalOn && <PaypalDeclined />}
                {paypalOn && (
                  <PaypalPayRow
                    compact
                    checked={paymentMethod === 'paypal'}
                    onSelect={() => {
                      payTouched.current = true
                      setPaymentMethod('paypal')
                    }}
                  />
                )}
                <PaymentSections
                  compact
                  amountInr={finalTotal}
                  upi={upiEnabled}
                  razorpay={isRazorpayEnabled}
                  bankTransfer={bankAvailable}
                  cod={codAvailable}
                  manual={manualAvailable}
                  manualMethods={manualMethods}
                  value={isHosted(paymentMethod) ? null : paymentMethod}
                  onChange={v => {
                    payTouched.current = true
                    setPaymentMethod(v)
                  }}
                />
                {paymentMethod === 'manual' && manualAvailable && (
                  <div className="ui-card text-xs text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg px-3 py-2">
                    {t('manualNotice')}
                  </div>
                )}
                {noPaymentMethod && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {t('noPaymentMethod')}
                  </p>
                )}
                {!serviceable && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {notServiceableText}
                  </p>
                )}
              </div>

              {submitError && (
                <div className="ui-card mb-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-3 py-2 rounded-lg text-sm">
                  <p>{submitError}</p>
                  {existingOrder && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      <LocaleLink
                        href={`${ordersPath}/${existingOrder.id}`}
                        className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-xs font-medium transition-colors"
                      >
                        {t('goToOrder', { number: existingOrder.orderNumber })}
                      </LocaleLink>
                      <button
                        type="button"
                        onClick={handleCancelPreviousOrder}
                        disabled={isCancellingPrevious}
                        className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition-colors disabled:bg-red-300"
                      >
                        {isCancellingPrevious ? t('cancelling') : t('cancelPrevious')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {noPaymentMethod ? (
                <div className="ui-card bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-3 rounded-lg text-sm">
                  {hasDigital ? tpay('digitalNeedsOnlinePay') : t('unableToAccept')}
                </div>
              ) : (
                <form onSubmit={handleSubmitOrder}>
                  <button
                    type="submit"
                    disabled={
                      !selectedAddress ||
                      addresses.length === 0 ||
                      belowMinimum ||
                      isLoadingShipping ||
                      !serviceable ||
                      (paymentMethod === 'cod' && !codAvailable) ||
                      (paymentMethod === 'bank_transfer' && !bankAvailable) ||
                      (chosenManualId != null && !chosenManual) ||
                      (paymentMethod === 'upi' && !upiEnabled) ||
                      hostedOff ||
                      (shippingCharge === null && !shippingError) ||
                      // Abroad the order is stored at the zone price: never without one for this address.
                      (abroad && !allDigital && shippingCharge === null) ||
                      storeTax.pending ||
                      isSubmitting ||
                      (paymentMethod === 'razorpay' && isRazorpayEnabled && !razorpayLoaded)
                    }
                    className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                        {isOnlinePay ? t('processing') : t('placingOrder')}
                      </>
                    ) : isLoadingShipping ? (
                      <>
                        <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full me-2" />
                        {t('calculatingDelivery')}
                      </>
                    ) : orderAndPay ? (
                      tpay('orderAndPay')
                    ) : (paymentMethod === 'razorpay' && isRazorpayEnabled) || (paymentMethod === 'upi' && upiEnabled) || (isHosted(paymentMethod) && !hostedOff) ? (
                      <>
                        <svg className="w-5 h-5 me-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
                          />
                        </svg>
                        {prices.rupees ? t('pay', { amount: two(finalTotal) }) : tpay('pay', { amount: prices.money(finalTotal) })}
                      </>
                    ) : paymentMethod === 'cod' ? (
                      <>
                        {t('placeCod')}
                        <svg className="w-5 h-5 ms-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
                          />
                        </svg>
                      </>
                    ) : paymentMethod === 'manual' ? (
                      <>
                        {t('placeManual')}
                        <svg className="w-5 h-5 ms-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </>
                    ) : (
                      <>
                        {t('placeOrder')}
                        <svg className="w-5 h-5 ms-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </>
                    )}
                  </button>
                </form>
              )}

              {isBuyNow ? (
                <button
                  onClick={() => router.back()}
                  className="flex w-full min-h-11 items-center justify-center text-center text-foreground-secondary hover:text-foreground font-medium mt-4"
                >
                  <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {t('goBack')}
                </button>
              ) : (
                <LocaleLink
                  href={cartPath}
                  className="flex w-full min-h-11 items-center justify-center text-center text-foreground-secondary hover:text-foreground font-medium mt-4"
                >
                  <span aria-hidden className="inline-block rtl:-scale-x-100">←</span> {t('backToCart')}
                </LocaleLink>
              )}

              <div className="mt-6 pt-6 border-t border-border-default">
                <div className="flex items-center gap-2 text-sm text-foreground-secondary">
                  <svg
                    className="w-5 h-5 text-green-600 dark:text-green-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                    />
                  </svg>
                  <span>{t('secureCheckout')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <AddressFormModal
          isOpen={showAddressModal}
          onClose={() => setShowAddressModal(false)}
          onSaved={newAddress => {
            setShowAddressModal(false)
            fetchAddresses(newAddress.id)
            setSelectedAddress(newAddress)
          }}
          isFirst={!isLoadingAddresses && addresses.length === 0}
          {...(isBusiness ? { portalHeader: 'business' } : {})}
        />
        <UpiManualDialog
          manual={upi.manual}
          busy={upi.busy}
          error={upi.error}
          onConfirm={upi.confirmUtr}
          onClose={() => {
            upi.dismissManual()
            setIsSubmitting(false)
          }}
        />
      </div>
    </div>
  )
}

export function CheckoutReviewPageVisitorWrapper() {
  return (
    <Suspense fallback={<CheckoutReviewSkeleton />}>
      <CheckoutReviewPage isBusiness={false} />
    </Suspense>
  )
}

export function CheckoutReviewPageBusinessWrapper() {
  return (
    <Suspense fallback={<CheckoutReviewSkeleton />}>
      <CheckoutReviewPage isBusiness={true} />
    </Suspense>
  )
}
