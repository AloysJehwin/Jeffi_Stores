import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { taxLineName } from '@jeffi/i18n'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, Check, Copy, MapPin, ShieldCheck, Truck } from 'lucide-react-native'
import { ArrowLeft, LogIn } from '../../src/ui/dir-icons'
import { useLocale, useTranslations } from 'use-intl'
import {
  Badge, Button, Card, EmptyState, Label, Notice, Radio, Screen, ScreenHeader, Skeleton, SummarySkeleton, Text, TextButton, TextField,
  toast,
} from '../../src/ui'
import AiInsight from '../../src/components/cart/AiInsight'
import { AddAddressSheet } from '../../src/components/account/AddressSheet'
import CouponHintBanner from '../../src/components/checkout/CouponHintBanner'
import { BuyNowReviewRow, CartReviewRow } from '../../src/components/checkout/CheckoutItemRow'
import { PaymentSections } from '../../src/components/checkout/PaymentSections'
import { useCheckoutStore, type PayMethod } from '../../src/components/checkout/checkoutStore'
import { cartTax, cartTotal, digitalLinesSubtotal, isDigitalLine, linePrice, money } from '../../src/components/cart/lines'
import {
  applyCoupon,
  getCart,
  getCheckoutIntent,
  getPrimaryImage,
  getStoreSettings,
  type BuyNowIntent,
  type CouponResult,
} from '../../src/api/cart'
import { listAddresses } from '../../src/api/addresses'
import { cancelOrder } from '../../src/api/orders'
import { api } from '../../src/api/client'
import { useAuthStore } from '../../src/stores/authStore'
import { useStoreRegion } from '../../src/stores/regionStore'
import { useBusiness, useUpdateChannelsLabel } from '../../src/components/account/hooks'
import { businessDiscountPreview } from '../../src/api/business'
import { useStoreConfig } from '../../src/hooks/useStoreConfig'
import { manualChoice } from '../../src/api/manualPay'
import { fieldPhone } from '../../src/lib/storePhone'
import { addressCountry, countryUnder, townLine } from '../../src/lib/addressLines'
import { crossesCustoms, isEuropeanStore } from '../../src/lib/europe'
import { reviewPromises } from '../../src/lib/indianTiles'
import { invalidateEddCache } from '../../src/lib/edd'
import { trackBeginCheckout } from '../../src/lib/analytics'
import { calendarDate } from '../../src/lib/format'
import { status, useTokens } from '../../src/theme'
import type { Address } from '../../src/types'
import { ltr } from '../../src/i18n/bidi'

// Mirror of controller-service components/shared/CheckoutReviewPage.tsx (the storefront's /checkout/review) at the
// mobile breakpoint. Placing the order hands off to checkout/payment, which runs Razorpay or the COD order.

interface ShippingQuote {
  charge?: number | null
  codFee?: number | null
  serviceable?: boolean
  source?: string
  freeShippingThreshold?: number
  error?: string
  /** Variants' / sub-variants' extra delivery charge, already inside charge. */
  optionCharge?: number
  /** Abroad: why the store's zones can't take the address. */
  refusal?: 'country' | 'area' | 'weight'
}

/** POST /api/checkout/tax: null for a store that charges no tax of its own. */
interface StoreTax {
  lines: { name: string; rate: number; amount: number }[]
  /** What the total rises by where prices leave the tax out. */
  added: number
  included: boolean
}

const HEADING = 'font-display text-xl font-extrabold text-foreground'

function eddLabel(ymd: string) {
  const d = new Date(ymd + 'T00:00:00')
  return Number.isNaN(d.getTime()) ? '' : calendarDate(d, { weekday: 'long', day: 'numeric', month: 'long' })
}

/** An address choice: radio, name, two address lines and the phone. */
function AddressSkeleton() {
  return (
    <View className="flex-row items-start gap-3 rounded-panel border-2 border-border-default p-4">
      <Skeleton width={22} height={22} rounded="rounded-full" />
      <View className="flex-1 gap-2">
        <Skeleton height={15} width="45%" />
        <Skeleton height={12} width="85%" rounded="rounded" />
        <Skeleton height={12} width="60%" rounded="rounded" />
        <Skeleton height={12} width="40%" rounded="rounded" />
      </View>
    </View>
  )
}

/** The loaded review's shape: address card, item rows, delivery date, summary. */
function ReviewLoading() {
  return (
    <View className="flex-1 overflow-hidden px-4 pt-4">
      <View className="gap-6">
        <Card>
          <View className="mb-4 flex-row items-center justify-between">
            <Skeleton height={22} width={160} />
            <Skeleton height={14} width={110} rounded="rounded" />
          </View>
          <AddressSkeleton />
        </Card>
        <Card>
          <Skeleton height={22} width={180} className="mb-6" />
          <View className="gap-4">
            {[0, 1].map(i => (
              <View key={i} className={`flex-row gap-4 pb-4 ${i === 0 ? 'border-b border-border-default' : ''}`}>
                <Skeleton width={80} height={80} rounded="rounded-xl" />
                <View className="flex-1 gap-2">
                  <Skeleton height={15} />
                  <Skeleton height={15} width="55%" />
                  <Skeleton height={12} width="40%" rounded="rounded" className="mt-1" />
                  <Skeleton height={14} width={80} />
                </View>
              </View>
            ))}
          </View>
        </Card>
        <Card className="flex-row items-start gap-4">
          <Skeleton width={32} height={32} />
          <View className="flex-1 gap-2">
            <Skeleton height={12} width={110} rounded="rounded" />
            <Skeleton height={20} width={180} />
          </View>
        </Card>
        <SummarySkeleton />
      </View>
    </View>
  )
}

export default function CheckoutReviewScreen() {
  const router = useRouter()
  const tr = useTranslations('mobile.checkout')
  const cartTr = useTranslations('mobile.cart')
  const taxTr = useTranslations('common.tax')
  const locale = useLocale()
  const coupons = useTranslations('mobile.coupons')
  const deliveryTr = useTranslations('mobile.delivery')
  const common = useTranslations('common')
  const updatesVia = useUpdateChannelsLabel()
  const qc = useQueryClient()
  const t = useTokens()
  const params = useLocalSearchParams<{ intent?: string; couponCode?: string; addressId?: string }>()
  const intentToken = params.intent || null
  const couponFromParams = params.couponCode || null
  const user = useAuthStore(s => s.user)
  const authLoading = useAuthStore(s => s.isLoading)
  const storeConfig = useStoreConfig()
  const { razorpayEnabled, codEnabled, gstEnabled, upiEnabled = false, bankTransferEnabled = false, manualPaymentsEnabled = false } = storeConfig.flags
  const submitError = useCheckoutStore(s => s.submitError)
  const existingOrder = useCheckoutStore(s => s.existingOrder)

  // ── data ──
  const intentQ = useQuery({
    queryKey: ['checkout-intent', intentToken],
    queryFn: () => getCheckoutIntent(intentToken!),
    enabled: !!intentToken && !!user,
    retry: false,
    staleTime: Infinity,
  })
  const buyNow: BuyNowIntent | null = intentQ.data?.mode === 'buyNow' ? intentQ.data : null
  const isBuyNow = !!buyNow
  const intentPending = !!intentToken && (intentQ.isLoading || (!intentQ.data && !intentQ.isError))
  const imageQ = useQuery({
    queryKey: ['primary-image', buyNow?.productId, buyNow?.variantId ?? null],
    queryFn: () => getPrimaryImage(buyNow!.productId, buyNow!.variantId),
    enabled: !!buyNow,
    retry: false,
  })

  const cartQ = useQuery({ queryKey: ['cart'], queryFn: getCart, enabled: !!user })
  const cartItems = cartQ.data?.items ?? []
  const cartCount = cartItems.length

  // begin_checkout once per visit, after the buy-now line or the cart has loaded (the web's rule).
  const beganCheckout = useRef(false)
  useEffect(() => {
    if (beganCheckout.current || intentPending) return
    if (isBuyNow) {
      beganCheckout.current = true
      trackBeginCheckout([
        {
          sku: buyNow!.sku,
          name: buyNow!.productName,
          price: buyNow!.price,
          quantity: buyNow!.qty,
          variant: buyNow!.subVariantName || buyNow!.variantName,
        },
      ])
      return
    }
    if (!cartQ.isSuccess || cartItems.length === 0) return
    beganCheckout.current = true
    trackBeginCheckout(
      cartItems.map(i => ({
        sku: i.sub_variant?.sku || i.variant?.sku || i.products?.sku,
        name: i.products?.name || '',
        price: Number(
          Number(i.price_at_addition) > 0
            ? i.price_at_addition
            : (i.sub_variant?.price ?? i.variant?.price ?? i.products?.base_price ?? 0)
        ),
        quantity: Number(i.quantity) || 1,
        variant: i.sub_variant?.sub_variant_name || i.variant?.variant_name || null,
      }))
    )
  }, [intentPending, isBuyNow, buyNow, cartQ.isSuccess, cartItems])

  const addrQ = useQuery({ queryKey: ['addresses'], queryFn: listAddresses, enabled: !!user })
  const addresses = addrQ.data ?? []
  const [selectedAddress, setSelectedAddress] = useState<Address | null>(null)
  const [showAddressModal, setShowAddressModal] = useState(false)

  const settingsQ = useQuery({ queryKey: ['store-settings'], queryFn: getStoreSettings, staleTime: 300_000 })
  const minOrderAmount = typeof settingsQ.data?.minOrderAmount === 'number' ? settingsQ.data.minOrderAmount : 0

  const [couponCode, setCouponCode] = useState('')
  const [appliedCoupon, setAppliedCoupon] = useState<CouponResult | null>(null)
  const [couponError, setCouponError] = useState('')
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false)
  const [notes, setNotes] = useState('')
  const business = useBusiness()
  const region = useStoreRegion()
  const [paymentMethod, setPaymentMethod] = useState<PayMethod>(upiEnabled ? 'upi' : razorpayEnabled ? 'razorpay' : business.isBusiness ? 'manual' : 'cod')
  const methodChosen = useRef(false)
  const chooseMethod = (m: PayMethod) => {
    methodChosen.current = true
    setPaymentMethod(m)
  }
  // UPI is the default once the flags arrive (the fallback config has it off), unless the user already picked.
  useEffect(() => {
    if (upiEnabled && !methodChosen.current && paymentMethod === 'razorpay') setPaymentMethod('upi')
  }, [upiEnabled, paymentMethod])
  const [cancellingPrevious, setCancellingPrevious] = useState(false)

  // Fresh visit: no stale error from an earlier attempt.
  useEffect(() => {
    useCheckoutStore.getState().clearError()
  }, [])

  // Signed out → login, like the web's redirect.
  const sentToLogin = useRef(false)
  useEffect(() => {
    if (!authLoading && !user && !sentToLogin.current) {
      sentToLogin.current = true
      router.push('/(auth)/login')
    }
  }, [authLoading, user, router])

  // Default / URL-chosen address once the list arrives.
  useEffect(() => {
    if (!addrQ.data) return
    setSelectedAddress(prev => {
      if (prev && addrQ.data.some(a => a.id === prev.id)) return addrQ.data.find(a => a.id === prev.id) ?? prev
      if (prev) return prev
      const fromUrl = params.addressId ? addrQ.data.find(a => a.id === params.addressId) : null
      return fromUrl || addrQ.data.find(a => a.is_default) || addrQ.data[0] || null
    })
  }, [addrQ.data, params.addressId])

  // An expired / foreign intent goes home; an empty cart goes back to the cart (only while this screen is on top).
  useFocusEffect(
    useCallback(() => {
      if (intentQ.isError) {
        router.replace('/(tabs)')
        return
      }
      if (!user || intentPending || isBuyNow || !cartQ.isSuccess) return
      if (cartQ.data.items.length === 0) router.replace('/(tabs)/cart')
    }, [intentQ.isError, user, intentPending, isBuyNow, cartQ.isSuccess, cartQ.data, router])
  )

  // ── money ──
  const cartSubtotal = isBuyNow ? buyNow!.price * buyNow!.qty : cartTotal(cartItems, gstEnabled)
  const hasDigital = isBuyNow ? !!buyNow!.isDigital : cartItems.some(isDigitalLine)
  const allDigital = isBuyNow ? !!buyNow!.isDigital : cartItems.length > 0 && cartItems.every(isDigitalLine)
  const physicalSubtotal = isBuyNow ? cartSubtotal : Math.max(0, cartSubtotal - digitalLinesSubtotal(cartItems, gstEnabled))
  // A business account's per-category discount, worked out by the server as the order will be.
  const bizPreviewQ = useQuery({
    queryKey: ['business-discount', intentToken, isBuyNow ? 'buyNow' : JSON.stringify(cartItems.map(i => [i.id, i.quantity]))],
    queryFn: () =>
      businessDiscountPreview(
        isBuyNow
          ? { mode: 'buyNow', productId: buyNow!.productId, variantId: buyNow!.variantId, subVariantId: buyNow!.subVariantId, qty: buyNow!.qty, price: buyNow!.price }
          : { mode: 'cart' }
      ),
    enabled: business.approved && (isBuyNow || cartItems.length > 0),
  })
  const businessDiscountAmount = business.approved
    ? Math.round(Number(bizPreviewQ.data?.businessDiscountAmount ?? 0) * 100) / 100
    : isBuyNow && Number(buyNow!.businessDiscount) > 0
      ? Math.round(Number(buyNow!.businessDiscount) * 100) / 100
      : 0
  const pin = selectedAddress?.postal_code ?? null
  // Abroad the rate and the date need the address's country, and a zone may take an address with no postcode; each
  // line names the unit bought, as a box weighs its pieces.
  const abroad = !region.isIndia
  const rateCountry = abroad && selectedAddress ? addressCountry(selectedAddress, region.country) : ''

  const shipItems = isBuyNow
    ? [{ productId: buyNow!.productId, variantId: buyNow!.variantId, subVariantId: buyNow!.subVariantId, quantity: buyNow!.qty, ...(abroad ? { buyUnit: buyNow!.buyUnit } : {}) }]
    : cartItems
        .filter(i => !isDigitalLine(i))
        .map(i => ({
          productId: i.product_id,
          variantId: i.variant_id || null,
          subVariantId: i.sub_variant_id || null,
          quantity: parseFloat(String(i.quantity)),
          ...(abroad ? { buyUnit: i.buy_unit || null } : {}),
        }))
  const isCod = paymentMethod === 'cod'
  const shipQ = useQuery({
    queryKey: ['shipping-rate', pin, physicalSubtotal, isCod, JSON.stringify(shipItems), ...(rateCountry ? [rateCountry] : [])],
    queryFn: () =>
      api<ShippingQuote>('/api/shipping/rate', {
        method: 'POST',
        body: JSON.stringify({ destinationPin: pin, cartItems: shipItems, subtotal: physicalSubtotal, isCod, ...(rateCountry ? { country: rateCountry } : {}) }),
      }),
    enabled: (!!pin || !!rateCountry) && cartSubtotal > 0 && !allDigital && shipItems.length > 0,
    retry: false,
  })

  let shippingCharge: number | null = null
  let shippingError = ''
  let serviceable = true
  let shippingMeta: { source?: string; freeShippingThreshold?: number } | null = null
  const isLoadingShipping = shipQ.isFetching
  if ((pin || rateCountry) && cartSubtotal > 0) {
    if (allDigital) shippingCharge = 0
    else if (shipQ.isError) shippingError = 'Could not fetch rate'
    else if (shipQ.data) {
      if (shipQ.data.serviceable === false) {
        serviceable = false
        shippingError = 'Delivery is not available to this pincode.'
      } else if (shipQ.data.charge != null) {
        shippingCharge = Number(shipQ.data.charge)
        shippingMeta = { source: shipQ.data.source, freeShippingThreshold: shipQ.data.freeShippingThreshold }
      } else shippingError = shipQ.data.error || 'Unavailable'
    }
  }
  const codFee = isCod && shipQ.data?.codFee != null ? Number(shipQ.data.codFee) : 0
  // Abroad the refusal names the reason, never a pincode.
  const refusal = shipQ.data?.refusal
  const notServiceableText = !rateCountry
    ? tr(shipQ.data?.source === 'no_courier' ? 'delivery.noCourier' : 'delivery.notServiceable')
    : refusal === 'weight'
      ? tr('zones.tooHeavy')
      : refusal === 'area'
        ? tr('zones.areaNotServed')
        : tr('zones.countryNotServed')
  // A delivery across a customs border may owe import duties on arrival, not in this total.
  const dutyNotice = !!rateCountry && serviceable && !allDigital && crossesCustoms(region.country, rateCountry)

  const physical = cartItems.filter(i => !isDigitalLine(i))
  const extraDays = isBuyNow
    ? Number(buyNow!.extraDeliveryDays ?? 0)
    : Math.max(0, ...physical.map(i => Number(i.products?.extra_delivery_days ?? 0) + Number(i.option_extra_days ?? 0)))
  const handlingDays = isBuyNow ? Number(buyNow!.handlingDays ?? 0) : Math.max(0, ...physical.map(i => Number(i.products?.handling_days ?? 0)))
  // Abroad the zone that prices the address also dates it, found by its country.
  const eddWhere = rateCountry ? `pin=${encodeURIComponent(pin ?? '')}&country=${rateCountry}` : `pin=${pin}`
  const eddQ = useQuery({
    queryKey: ['checkout-edd', pin, extraDays, handlingDays, ...(rateCountry ? [rateCountry] : [])],
    queryFn: () => api<{ edd?: string }>(`/api/products/edd?${eddWhere}&extraDays=${extraDays}&handlingDays=${handlingDays}`),
    enabled: (!!pin || !!rateCountry) && !allDigital,
    retry: false,
  })

  const discountAmount = appliedCoupon?.discountAmount ?? 0
  // The tax of a store abroad, as the order will be charged it. Where prices leave it out the total waits for it.
  const taxOf =
    region.taxRegime === 'simple' && rateCountry && (allDigital || shippingCharge != null)
      ? JSON.stringify({
          lines: isBuyNow
            ? [{ productId: buyNow!.productId, amount: cartSubtotal }]
            : cartItems.map(i => ({ productId: i.product_id, amount: linePrice(i, gstEnabled) * Number(i.quantity) })),
          discount: discountAmount,
          business: businessDiscountAmount,
          shipping: shippingCharge ?? 0,
          country: rateCountry,
          state: selectedAddress?.state,
        })
      : ''
  const taxQ = useQuery({
    queryKey: ['checkout-tax', taxOf],
    queryFn: () => api<{ tax: StoreTax | null }>('/api/checkout/tax', { method: 'POST', body: taxOf }),
    enabled: !!taxOf,
    retry: true,
    retryDelay: 3000,
  })
  const storeTax = taxOf ? (taxQ.data?.tax ?? null) : null
  const taxPending = !!taxOf && !taxQ.data && region.pricesIncludeTax === false
  const finalTotal = Math.max(0, cartSubtotal - discountAmount - businessDiscountAmount + (shippingCharge ?? 0) + codFee) + (storeTax?.added ?? 0)
  const belowMinimum = minOrderAmount > 0 && cartSubtotal > 0 && cartSubtotal < minOrderAmount
  const tax = isBuyNow ? 0 : cartTax(cartItems, gstEnabled)

  // The business portal offers online or manual payment, never COD; manual can't deliver digital lines.
  const codAvailable =
    !business.isBusiness &&
    !hasDigital &&
    codEnabled &&
    (isBuyNow ? true : cartItems.length > 0 && cartItems.every(i => i.products?.is_cod_allowed !== false))
  const manualAvailable = business.isBusiness && !hasDigital
  // A shopper in a store in Europe confirms with "Order and pay", whatever the method, as the law there asks.
  const orderAndPay = !business.isBusiness && isEuropeanStore(region.country)
  // A transfer is checked by hand, so it can't deliver digital lines either.
  const bankAvailable = bankTransferEnabled && !hasDigital
  // PayPal, Wise and the like are checked by hand as well.
  const manualMethods = manualPaymentsEnabled && !hasDigital ? (storeConfig.manualMethods ?? []) : []
  const manualKey = manualMethods.map(m => m.id).join(',')
  const chosenManual = manualMethods.find(m => manualChoice(m.id) === paymentMethod) ?? null
  const noPaymentMethod = !upiEnabled && !razorpayEnabled && !bankAvailable && !codAvailable && !manualAvailable && manualMethods.length === 0
  const methodUnavailable =
    (paymentMethod === 'upi' && !upiEnabled) ||
    (paymentMethod === 'razorpay' && !razorpayEnabled) ||
    (paymentMethod === 'bank_transfer' && !bankAvailable) ||
    (paymentMethod === 'cod' && !codAvailable) ||
    (paymentMethod === 'manual' && !manualAvailable) ||
    (paymentMethod.startsWith('method:') && !chosenManual)

  // Keep the chosen method valid as flags / the cart change.
  useEffect(() => {
    if (!methodUnavailable) return
    const next: PayMethod | null = upiEnabled
      ? 'upi'
      : razorpayEnabled
        ? 'razorpay'
        : manualAvailable
          ? 'manual'
          : codAvailable
            ? 'cod'
            : bankAvailable
              ? 'bank_transfer'
              : manualMethods[0]
                ? manualChoice(manualMethods[0].id)
                : null
    if (next && next !== paymentMethod) setPaymentMethod(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentMethod, methodUnavailable, upiEnabled, razorpayEnabled, codAvailable, manualAvailable, bankAvailable, manualKey])

  // ── coupon ──
  const runApply = async (code: string) => {
    setIsApplyingCoupon(true)
    setCouponError('')
    try {
      setAppliedCoupon(await applyCoupon({ code, subtotal: cartSubtotal }))
      setCouponError('')
    } catch (e) {
      setCouponError(e instanceof Error && e.message ? e.message : coupons('invalid'))
      setAppliedCoupon(null)
    } finally {
      setIsApplyingCoupon(false)
    }
  }
  const handleApplyCoupon = () => {
    if (couponCode.trim()) runApply(couponCode)
  }
  // The cart's coupon arrives as ?couponCode= (and the review-coupon banner applies the same way).
  const autoApplied = useRef<string | null>(null)
  const [hintCode, setHintCode] = useState<string | null>(null)
  const pendingCode = hintCode || couponFromParams
  useEffect(() => {
    if (!pendingCode || appliedCoupon || cartSubtotal === 0 || autoApplied.current === pendingCode) return
    autoApplied.current = pendingCode
    setCouponCode(pendingCode)
    applyCoupon({ code: pendingCode, subtotal: cartSubtotal })
      .then(d => {
        if (d.couponId) setAppliedCoupon(d)
      })
      .catch(() => {})
  }, [pendingCode, appliedCoupon, cartSubtotal])

  const handleCancelPrevious = async () => {
    if (!existingOrder) return
    setCancellingPrevious(true)
    try {
      await cancelOrder(existingOrder.id)
      useCheckoutStore.getState().clearError()
      toast.success(tr('previousCancelled'))
      qc.invalidateQueries({ queryKey: ['orders'] })
    } catch (e) {
      useCheckoutStore.getState().fail(e instanceof Error ? e.message : tr('cancelFailed'), existingOrder)
    } finally {
      setCancellingPrevious(false)
    }
  }

  const handleSubmit = () => {
    useCheckoutStore.getState().clearError()
    if (!selectedAddress) return toast.info(tr('selectAddressFirst'))
    if (belowMinimum) {
      return toast.info(tr('minimum.toast', { minimum: money(minOrderAmount, 'raw'), amount: money(minOrderAmount - cartSubtotal) }))
    }
    if (!serviceable) return toast.info(notServiceableText)
    if (noPaymentMethod || methodUnavailable) {
      return toast.info(tr('noMethod'))
    }
    useCheckoutStore.getState().begin({
      mode: isBuyNow ? 'buyNow' : 'cart',
      intent: intentToken,
      address: selectedAddress,
      method: paymentMethod,
      couponId: appliedCoupon?.couponId || null,
      discountAmount: discountAmount + businessDiscountAmount,
      shippingAmount: shippingCharge ?? 0,
      codFeeAmount: codFee,
      notes,
      total: finalTotal,
    })
    router.push(paymentMethod === 'upi' ? '/checkout/upi' : '/checkout/payment')
  }

  // ── render ──
  // i18n-keys: mobile.checkout.promise.*
  const promises = reviewPromises(!abroad).map(id => ({ id, text: tr(`promise.${id}`, { channels: updatesVia }) }))
  // i18n-keys: mobile.checkout.address.type.*
  const typeLabel = (type: string) => (tr.has(`address.type.${type}`) ? tr(`address.type.${type}`) : type.charAt(0).toUpperCase() + type.slice(1))
  const header = <ScreenHeader title={tr('title')} />
  if (!user || authLoading || cartQ.isLoading || intentPending) {
    return (
      <Screen header={header} mode="none" loading={authLoading || !!user} skeleton={<ReviewLoading />}>
        <EmptyState fill icon={LogIn} title={tr('signInTitle')} actionLabel={tr('signIn')} onAction={() => router.push('/(auth)/login')} />
      </Screen>
    )
  }

  const placeDisabled =
    !selectedAddress ||
    addresses.length === 0 ||
    belowMinimum ||
    isLoadingShipping ||
    !serviceable ||
    methodUnavailable ||
    taxPending ||
    (shippingCharge === null && !shippingError)

  const recapItems = isBuyNow
    ? [{ name: buyNow!.variantName ? `${buyNow!.productName} ${buyNow!.variantName}` : buyNow!.productName, category: null, brand: buyNow!.brandName ?? null, qty: buyNow!.qty }]
    : cartItems.map(it => ({
        name: it.variant?.variant_name ? `${it.products?.name} ${it.variant.variant_name}` : it.products?.name || 'Item',
        category: null,
        brand: it.products?.brand_name ?? null,
        qty: Number(it.quantity) || 1,
      }))

  return (
    <Screen header={header} mode="keyboard" scrollProps={{ showsVerticalScrollIndicator: false }}>
      <View className="gap-4">
        <View className="gap-6">
          {recapItems.length > 0 && (
            <AiInsight
              kind="recap"
              className="-mb-2"
              body={{
                cart: recapItems,
                total: Math.round((cartSubtotal || 0) * 100) / 100,
                itemCount: recapItems.reduce((s, c) => s + c.qty, 0),
              }}
            />
          )}

          {/* Delivery Address */}
          <Card>
            <View className="mb-4 flex-row items-center justify-between">
              <Text accessibilityRole="header" className={`shrink ${HEADING}`}>
                {tr('address.title')}
              </Text>
              <TextButton label={tr('address.addNew')} onPress={() => setShowAddressModal(true)} className="self-center" />
            </View>

            {addrQ.isLoading ? (
              <View className="gap-3">
                <AddressSkeleton />
                <AddressSkeleton />
              </View>
            ) : addresses.length === 0 ? (
              <EmptyState
                icon={MapPin}
                title={tr('address.none')}
                actionLabel={tr('address.add')}
                onAction={() => setShowAddressModal(true)}
              />
            ) : (
              <View className="gap-3">
                {addresses.map(address => {
                  const selected = selectedAddress?.id === address.id
                  return (
                    <Radio key={address.id} card selected={selected} onSelect={() => setSelectedAddress(address)}>
                      <View>
                        <View className="mb-1 flex-row flex-wrap items-center gap-2">
                          <Text className="text-[15px] font-semibold text-foreground">{address.full_name}</Text>
                          {address.is_default ? <Badge label={tr('address.default')} tone="success" size="sm" /> : null}
                          <Badge label={typeLabel(address.address_type)} size="sm" />
                        </View>
                        <Text className="text-sm text-foreground-secondary">
                          {address.address_line1}
                          {address.address_line2 ? `, ${address.address_line2}` : ''}
                        </Text>
                        {address.landmark ? <Text className="text-sm text-foreground-secondary">{tr('address.landmark', { landmark: address.landmark })}</Text> : null}
                        <Text className="text-sm text-foreground-secondary">
                          {townLine(address, region.country)}
                        </Text>
                        {countryUnder(address, region.country) ? <Text className="text-sm text-foreground-secondary">{countryUnder(address, region.country)}</Text> : null}
                        <Text className="mt-1 text-sm text-foreground-secondary">{tr('address.phone', { phone: ltr(address.phone) })}</Text>
                      </View>
                    </Radio>
                  )
                })}
              </View>
            )}
          </Card>

          {/* Order Items */}
          <Card>
            <Text accessibilityRole="header" className={`mb-6 ${HEADING}`}>
              {isBuyNow ? tr('items.single') : tr('items.title', { count: cartCount })}
            </Text>
            <View className="gap-4">
              {isBuyNow ? (
                <BuyNowReviewRow item={buyNow!} imageUrl={imageQ.data ?? null} gstEnabled={gstEnabled} />
              ) : (
                cartItems.map((item, i) => (
                  <CartReviewRow key={item.id} item={item} gstEnabled={gstEnabled} last={i === cartItems.length - 1} />
                ))
              )}
            </View>
            {!isBuyNow && (
              <Button label={tr('items.modifyCart')} icon={ArrowLeft} variant="ghost" size="md" onPress={() => router.navigate('/(tabs)/cart')} className="mt-2" />
            )}
          </Card>

          {/* Expected Delivery Date */}
          <Card>
            <View className="flex-row items-start gap-4">
              <View className="mt-0.5">
                <Truck size={32} color={t.accent500} strokeWidth={1.5} />
              </View>
              <View className="flex-1">
                {allDigital ? (
                  <>
                    <Text className="text-sm text-foreground-secondary">{tr('delivery.label')}</Text>
                    <Text className="text-lg font-semibold text-foreground">{tr('delivery.vault')}</Text>
                    <Text className="text-sm text-foreground-muted">{tr('delivery.vaultHint')}</Text>
                  </>
                ) : !selectedAddress ? (
                  <Text className="text-sm text-foreground-muted">{tr('delivery.selectAddress')}</Text>
                ) : eddQ.isLoading ? (
                  <View className="gap-2 py-0.5">
                    <Skeleton height={12} width={110} rounded="rounded" />
                    <Skeleton height={20} width={180} />
                  </View>
                ) : eddQ.data?.edd ? (
                  <>
                    <Text className="text-sm text-foreground-secondary">{tr('delivery.expected')}</Text>
                    <Text className="text-lg font-semibold text-foreground">{eddLabel(eddQ.data.edd)}</Text>
                  </>
                ) : (
                  <Text className="text-sm text-foreground-muted">{rateCountry ? tr('zones.dateUnavailable') : tr('delivery.unavailable')}</Text>
                )}
              </View>
            </View>
          </Card>

          {/* Delivery Promise */}
          {!allDigital && (
            <Card>
              <View className="flex-row items-start gap-4">
                <View className="mt-0.5">
                  <Copy size={32} color={t.accent500} strokeWidth={1.5} />
                </View>
                <View className="flex-1">
                  <Text accessibilityRole="header" className="mb-2 font-display text-base font-extrabold text-foreground">{tr('promise.title')}</Text>
                  <View className="gap-1.5">
                    {promises.map(p => (
                      <View key={p.id} className="flex-row items-center gap-2">
                        <Check size={16} color={status.success} strokeWidth={3} />
                        <Text className="flex-1 text-sm text-foreground-secondary">{p.text}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>
            </Card>
          )}
        </View>

        {/* Order Summary */}
        <Card>
          <Text accessibilityRole="header" className={`mb-6 ${HEADING}`}>
            {cartTr('summary.title')}
          </Text>

          <View className="mb-6 gap-3">
            <View className="flex-row justify-between">
              <Text className="text-foreground-secondary">{isBuyNow ? tr('summary.subtotal') : cartTr('summary.subtotalCount', { count: cartCount })}</Text>
              <Text className="text-foreground-secondary">{money(cartSubtotal)}</Text>
            </View>
            {!isBuyNow && gstEnabled && (
              <View className="flex-row justify-between">
                <Text className="text-sm text-foreground-muted">{cartTr('summary.inclGst')}</Text>
                <Text className="text-sm text-foreground-muted">{money(tax)}</Text>
              </View>
            )}
            {appliedCoupon && (
              <View className="flex-row justify-between">
                <Text className="text-sm font-medium text-green-600 dark:text-green-400">{coupons('row', { code: appliedCoupon.code })}</Text>
                <Text className="text-sm font-medium text-green-600 dark:text-green-400">{ltr(`−${money(appliedCoupon.discountAmount)}`)}</Text>
              </View>
            )}
            {businessDiscountAmount > 0 && (
              <View className="flex-row justify-between">
                <Text className="text-sm font-medium text-green-600 dark:text-green-400">{tr('summary.businessDiscount')}</Text>
                <Text className="text-sm font-medium text-green-600 dark:text-green-400">{ltr(`−${money(businessDiscountAmount)}`)}</Text>
              </View>
            )}
            <View className="flex-row items-center justify-between">
              <Text className="text-foreground-secondary">{tr('summary.deliveryCharges')}</Text>
              {allDigital ? (
                <Text className="font-medium text-green-600 dark:text-green-400">{tr('delivery.vault')}</Text>
              ) : isLoadingShipping ? (
                <Skeleton height={14} width={64} />
              ) : shippingError ? (
                <Text className="text-sm text-yellow-600 dark:text-yellow-400">{tr('summary.unavailable')}</Text>
              ) : shippingCharge != null ? (
                shippingCharge === 0 ? (
                  <Text className="font-medium text-green-600 dark:text-green-400">{tr('summary.free')}</Text>
                ) : (
                  <Text className="font-medium text-foreground-secondary">{money(shippingCharge)}</Text>
                )
              ) : (
                <Text className="text-sm text-foreground-muted">{tr('summary.selectAddress')}</Text>
              )}
            </View>
            {!allDigital && !isLoadingShipping && !shippingError && !!shippingCharge && Number(shipQ.data?.optionCharge ?? 0) > 0 ? (
              <Text className="-mt-1 text-xs text-foreground-muted">{deliveryTr('option.included', { amount: money(Number(shipQ.data?.optionCharge)) })}</Text>
            ) : null}
            {shippingCharge === 0 && shippingMeta?.source === 'free_threshold' && shippingMeta.freeShippingThreshold ? (
              <Text className="-mt-1 text-xs text-green-600 dark:text-green-400">
                {tr('summary.freeAbove', { amount: money(shippingMeta.freeShippingThreshold, 'loose') })}
              </Text>
            ) : null}
            {shippingCharge === 0 && shippingMeta?.source === 'admin_disabled' ? (
              <Text className="-mt-1 text-xs text-green-600 dark:text-green-400">{tr('summary.freeAlways')}</Text>
            ) : null}
            {dutyNotice ? <Notice title={tr('zones.dutyTitle')}>{tr('zones.dutyBody')}</Notice> : null}
            {isCod && codFee > 0 && (
              <View className="flex-row justify-between">
                <Text className="text-sm text-foreground-secondary">{tr('summary.codFee')}</Text>
                <Text className="text-sm text-foreground-secondary">{money(codFee)}</Text>
              </View>
            )}
            {taxPending ? <Text className="text-sm text-foreground-muted">{taxTr('working')}</Text> : null}
            {storeTax && !storeTax.included
              ? storeTax.lines.map(l => (
                  <View key={`${l.name} ${l.rate}`} className="flex-row justify-between">
                    <Text className="text-foreground-secondary">{taxLineName(l, locale)}</Text>
                    <Text className="text-foreground-secondary">{money(l.amount)}</Text>
                  </View>
                ))
              : null}
            <View className="border-t border-border-default pt-3">
              <View className="flex-row justify-between">
                <Text className="text-xl font-bold text-foreground">{cartTr('summary.total')}</Text>
                <Text className="text-xl font-bold text-foreground">{money(finalTotal)}</Text>
              </View>
              {storeTax?.included
                ? storeTax.lines.map(l => (
                    <View key={`${l.name} ${l.rate}`} className="mt-1 flex-row justify-between">
                      <Text className="text-xs text-foreground-muted">{taxTr('including', { tax: taxLineName(l, locale) })}</Text>
                      <Text className="text-xs text-foreground-muted">{money(l.amount)}</Text>
                    </View>
                  ))
                : null}
              {gstEnabled && <Text className="mt-1 text-xs text-foreground-muted">{cartTr('summary.taxInclusive')}</Text>}
            </View>
          </View>

          {/* Coupon */}
          <View className="mb-6">
            {appliedCoupon ? (
              <Notice tone="success">
                <View className="flex-row items-center justify-between">
                  <View className="flex-1">
                    <Text className="text-sm font-semibold text-green-700 dark:text-green-400">{ltr(appliedCoupon.code)}</Text>
                    {appliedCoupon.description ? (
                      <Text className="text-xs text-green-600 dark:text-green-500">{appliedCoupon.description}</Text>
                    ) : null}
                  </View>
                  <TextButton
                    label={common('actions.remove')}
                    tone="danger"
                    accessibilityLabel={coupons('removeA11y', { code: appliedCoupon.code })}
                    onPress={() => {
                      setAppliedCoupon(null)
                      setCouponCode('')
                      setCouponError('')
                    }}
                    className="ml-3 self-center"
                  />
                </View>
              </Notice>
            ) : (
              <View>
                <CouponHintBanner hidden={!!couponFromParams || !!hintCode} onApply={setHintCode} />
                <Label>{tr('coupon.have')}</Label>
                <View className="flex-row items-start gap-2">
                  <TextField
                    value={couponCode}
                    onChangeText={v => {
                      setCouponCode(v.toUpperCase())
                      setCouponError('')
                    }}
                    onSubmitEditing={handleApplyCoupon}
                    placeholder={tr('coupon.placeholder')}
                    accessibilityLabel={coupons('code')}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    returnKeyType="done"
                    error={couponError || null}
                    containerClassName="flex-1"
                  />
                  <Button label={coupons('apply')} block={false} loading={isApplyingCoupon} disabled={!couponCode.trim()} onPress={handleApplyCoupon} />
                </View>
              </View>
            )}
          </View>

          {belowMinimum && (
            <Text className="mb-3 text-center text-xs font-medium text-red-500">
              {tr('minimum.inline', { minimum: money(minOrderAmount, 'raw'), amount: money(minOrderAmount - cartSubtotal) })}
            </Text>
          )}

          {/* Order Notes */}
          <TextField
            label={tr('notes.label')}
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            placeholder={tr('notes.placeholder')}
            containerClassName="mb-4"
          />

          {/* Payment Method: the app's UPI flow above Razorpay (without UPI), bank transfer, COD and the business manual payment. */}
          <View className="mb-4 gap-2">
            <PaymentSections
              value={paymentMethod}
              onChange={chooseMethod}
              upi={upiEnabled}
              razorpay={razorpayEnabled}
              bank={bankAvailable}
              cod={codAvailable}
              manual={manualAvailable}
              methods={manualMethods}
            />
            {paymentMethod === 'manual' && manualAvailable && (
              <Notice tone="info">{tr('manualNotice')}</Notice>
            )}
            {paymentMethod === 'bank_transfer' && bankAvailable && <Notice tone="info">{tr('bankNotice')}</Notice>}
            {noPaymentMethod && <Text className="text-xs text-red-600 dark:text-red-400">{tr('noMethod')}</Text>}
            {!serviceable && (
              <Text className="text-xs text-red-600 dark:text-red-400">{notServiceableText}</Text>
            )}
          </View>

          {submitError ? (
            <Notice tone="danger" className="mb-4">
              <Text className="text-sm text-red-700 dark:text-red-300">{submitError}</Text>
              {existingOrder && (
                <View className="mt-3 flex-row flex-wrap gap-2">
                  <Button
                    label={tr('goToOrder', { number: ltr(`#${existingOrder.orderNumber}`) })}
                    size="sm"
                    block={false}
                    onPress={() => router.push(`/orders/${existingOrder.id}`)}
                  />
                  <Button
                    label={tr('cancelPrevious')}
                    variant="destructive"
                    size="sm"
                    block={false}
                    loading={cancellingPrevious}
                    loadingLabel={tr('cancelling')}
                    onPress={handleCancelPrevious}
                  />
                </View>
              )}
            </Notice>
          ) : null}

          {noPaymentMethod ? (
            <Notice tone="danger">{tr(hasDigital ? 'digitalNeedsOnlinePay' : 'cannotAccept')}</Notice>
          ) : (
            <Button
              {...(orderAndPay
                ? { label: tr('orderAndPay'), trailing: <Check size={20} color={status.white} strokeWidth={2.2} /> }
                : (paymentMethod === 'razorpay' && razorpayEnabled) || (paymentMethod === 'upi' && upiEnabled)
                ? { label: tr('pay', { amount: money(finalTotal) }), icon: ShieldCheck }
                : paymentMethod === 'cod'
                  ? { label: tr('placeCod'), trailing: <Banknote size={20} color={status.white} strokeWidth={2.2} /> }
                  : { label: tr('place'), trailing: <Check size={20} color={status.white} strokeWidth={2.2} /> })}
              loading={isLoadingShipping}
              loadingLabel={tr('calculating')}
              disabled={placeDisabled}
              haptics
              onPress={handleSubmit}
            />
          )}

          {isBuyNow ? (
            <Button label={tr('goBack')} icon={ArrowLeft} variant="ghost" size="md" onPress={() => router.back()} className="mt-2" />
          ) : (
            <Button label={tr('backToCart')} icon={ArrowLeft} variant="ghost" size="md" onPress={() => router.navigate('/(tabs)/cart')} className="mt-2" />
          )}

          <View className="mt-6 border-t border-border-default pt-6">
            <View className="flex-row items-center gap-2">
              <ShieldCheck size={20} color={status.success} strokeWidth={2} />
              <Text className="text-sm text-foreground-secondary">{tr('secure')}</Text>
            </View>
          </View>
        </Card>
      </View>

      <AddAddressSheet
        isOpen={showAddressModal}
        strict
        defaults={{
          full_name: user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : '',
          phone: fieldPhone(user?.phone),
          is_default: addrQ.data?.length === 0,
        }}
        onClose={() => setShowAddressModal(false)}
        onSaved={address => {
          setShowAddressModal(false)
          setSelectedAddress(address)
          invalidateEddCache()
          qc.invalidateQueries({ queryKey: ['addresses'] })
        }}
      />
    </Screen>
  )
}

