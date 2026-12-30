'use client'

import PriorPriceNote from '@/components/shared/PriorPrice'
import { announcesReduction, priorKey, shownPrior, type PriorPrice } from '@/lib/catalog/prior-price-shared'
import { useState, useEffect, useRef, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, calendarDay, formatDate, ownWayText, zonedToday } from '@jeffi/i18n'
import { useLocalizedHref, useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useCart } from '@/contexts/CartContext'
import { useFlyToCart } from '@/contexts/FlyToCartContext'
import { useToast } from '@/contexts/ToastContext'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import QuantityInput from '@/components/shared/QuantityInput'
import Popover from '@/components/ui/Popover'
import Select, { SEARCH_FROM } from '@/components/ui/Select'
import InCartQtyHint, { useUnitCapMessage } from '@/components/shared/InCartQtyHint'
import { inCartQuantity, pickerQtyCap } from '@/lib/catalog/cart-unit-cap'
import { round2 } from '@/lib/catalog/gst'
import { trackAddToCart, trackViewItem } from '@/lib/client/analytics'
import { resolveEdd } from '@/lib/shipping/edd-cache'
import { addressCountry, localityLine } from '@/lib/site/address-lines'
import { optionDelivery } from '@/lib/shipping/option-delivery'
import { OptionDeliveryNote } from '@/components/shared/DeliverySpeed'
import StickyAddToCartBar from './pdp/StickyAddToCartBar'
import { PDP_BUY_BUTTONS_ID, PDP_OPTIONS_ID, stickyBarAction } from './pdp/pdp'
import SubscribeOption, { type PurchaseMode } from '@/components/subscriptions/SubscribeOption'
import UnitLabel from '@/components/shared/UnitLabel'
import { addonChargedPrice, offersFor, type PricedOffer, type ProductAddon } from '@/lib/catalog/product-addons-shared'
import AddonChoices from '@/components/shared/AddonChoices'
import type { AddonLayout, AddonShow } from '@/components/shared/addon-choice-styles'
import { contentLabel, sellingUnitPrice, unitInForce, unitsInForce } from '@jeffi/api-contracts/src/selling-units'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useShopperPrices } from './useShopperPrices'
import { TaxNote } from '@/components/shared/CheckoutTax'

interface VariantImage {
  id: string
  image_url: string
  thumbnail_url: string
  is_primary: boolean
}

interface SubVariant {
  id: string
  sub_variant_name: string
  sku?: string | null
  price: number | null
  mrp: number | null
  price_ex_gst: number | null
  stock_status: string
  is_active: boolean
  extra_delivery_days?: number | null
  extra_delivery_charge?: number | string | null
}

interface Variant {
  id: string
  variant_name: string
  sku: string
  price: number | null
  mrp: number | null
  mrp_ex_gst: number | null
  price_ex_gst: number | null
  stock_status: string
  pricing_type?: string
  unit?: string
  numeric_value?: number | null
  variant_type?: string | null
  sub_variant_type?: string | null
  variant_images?: VariantImage[]
  sub_variants?: SubVariant[]
  extra_delivery_days?: number | null
  extra_delivery_charge?: number | string | null
}

interface ProductUnit {
  id: string
  variant_id: string | null
  sub_variant_id: string | null
  unit: string
  factor: number
  is_base: boolean
  is_purchase_default: boolean
  display_label: string | null
  dimension: string
  min_qty?: number | null
  max_qty?: number | null
  qty_step?: number | null
}

interface ProductActionsProps {
  productId: string
  productName: string
  sku: string
  stockStatus: string
  basePrice: number
  basePriceExGst?: number | null
  salePrice: number | null
  mrp: number | null
  gstPercentage: number | null
  variants: Variant[]
  variantType: string
  initialSkuParam?: string
  discountPct?: number | null
  onVariantChange?: (variant: Variant | null) => void
  /** The selected variant and sub-variant ids (media follows them). */
  onSelectionChange?: (variantId: string | null, subVariantId: string | null) => void
  onUnitChange?: (
    unitKey: string,
    unitLabel: string | null,
    unitMeta: { min: number; max: number | null; step: number; factor: number; dimension: string }
  ) => void
  productUnits?: ProductUnit[]
  extraDeliveryDays?: number
  handlingDays?: number
  is_active?: boolean
  launchDate?: string | null
  discontinueDate?: string | null
  isCodAllowed?: boolean | null
  stickyImage?: string | null
  digital?: boolean
  /** False for a digital product, also while the store's switch for them is off (`digital` follows the switch). */
  delivered?: boolean
  alreadyOwned?: boolean
  vaultUrl?: string | null
  isSubscription?: boolean
  subscriptionIntervals?: string[] | null
  /** Paid services and warranty plans (active), offered per variant. */
  addons?: ProductAddon[]
  /** The page places a ProductAddons part, so the buy box leaves the picker to it. */
  addonsPlaced?: boolean
  /** Rule 4(13) prior prices keyed by priorKey(); undefined where the page did not load them. */
  priorPrices?: Record<string, PriorPrice> | null
}

const VARIANT_COLLAPSE_LIMIT = 12

// i18n-keys: storefront.product.options.*
const MODE_LABELS: Record<string, string> = {
  unit: 'byPiece',
  weight: 'modes.weight',
  length: 'modes.length',
}

function getPerUnitRate(price: number, numeric_value: number, unit: string, money: (n: number) => string): string {
  if (!price || !numeric_value || numeric_value === 0) return ''
  let rate = price / numeric_value
  let label = `/${unit}`
  if (unit === 'g') {
    rate = (price / numeric_value) * 100
    label = '/100g'
  }
  return `${money(rate)}${label}`
}

/** The first option that can be bought, else the first. */
const firstBuyable = <T extends { stock_status?: string | null }>(list: T[]) => list.find(v => v.stock_status !== 'Out of Stock') ?? list[0]

export function useProductPurchase({
  productId,
  productName,
  sku,
  stockStatus,
  basePrice,
  basePriceExGst,
  salePrice,
  mrp,
  gstPercentage,
  variants,
  variantType,
  initialSkuParam,
  discountPct,
  onVariantChange,
  onSelectionChange,
  onUnitChange,
  productUnits: productUnitsProp,
  extraDeliveryDays = 0,
  handlingDays = 2,
  is_active = true,
  launchDate,
  discontinueDate,
  isCodAllowed,
  stickyImage,
  digital = false,
  delivered = true,
  alreadyOwned = false,
  vaultUrl = null,
  isSubscription = false,
  subscriptionIntervals = null,
  addons,
  addonsPlaced = false,
  priorPrices,
}: ProductActionsProps) {
  const { region, flags } = useStoreConfig()
  // Calendar days against the store's own today, as the cart API reads them.
  const today = zonedToday(region?.timeZone ?? TIME_ZONE)
  const isPreLaunch = !!launchDate && calendarDay(launchDate) > today
  const isDiscontinued = !!discontinueDate && calendarDay(discontinueDate) <= today
  const gstEnabled = flags.gstEnabled
  const prices = useShopperPrices()
  const { addToCart, cartItems } = useCart()
  const fly = useFlyToCart()
  const { showToast } = useToast()
  const router = useLocaleRouter()
  const t = useTranslations('storefront.product')
  const capMessage = useUnitCapMessage()
  const { user } = useAuth()
  const [edd, setEdd] = useState<string | null>(null)
  // Product days plus the picked option's, set once the selection is known below (effects run after render).
  const eddDaysRef = useRef(extraDeliveryDays)
  const [addresses, setAddresses] = useState<any[]>([])
  const [selectedPin, setSelectedPin] = useState<string | null>(null)
  const [showAddressPicker, setShowAddressPicker] = useState(false)
  // The Change button the address list hangs from.
  const addressPickerRef = useRef<HTMLButtonElement>(null)
  // Abroad the zone that dates an address is found by its country.
  const abroad = region?.isIndia === false
  useEffect(() => {
    if (!user) {
      resolveEdd(false, handlingDays, eddDaysRef.current).then(v => {
        if (v) setEdd(v)
      })
      return
    }
    fetch('/api/user/addresses')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const list = d?.addresses ?? []
        setAddresses(list)
        const pin = list.find((a: any) => a.is_default)?.postal_code ?? list[0]?.postal_code ?? null
        setSelectedPin(pin)
        return resolveEdd(true, handlingDays, eddDaysRef.current, undefined, abroad)
      })
      .then(v => {
        if (v) setEdd(v)
      })
      .catch(() => {})
  }, [user])
  function pickAddress(pin: string) {
    setSelectedPin(pin)
    setShowAddressPicker(false)
    const picked = abroad ? addresses.find((a: any) => a.postal_code === pin) : null
    const where = picked ? `pin=${encodeURIComponent(pin)}&country=${addressCountry(picked)}` : `pin=${pin}`
    fetch(
      `/api/products/edd?${where}&handlingDays=${handlingDays}${eddDaysRef.current > 0 ? '&extraDays=' + eddDaysRef.current : ''}`
    )
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.edd) setEdd(d.edd)
      })
      .catch(() => {})
  }
  const [isAddingToCart, setIsAddingToCart] = useState(false)
  const [isBuyingNow, setIsBuyingNow] = useState(false)
  const [quantity, setQuantity] = useState(1)
  const [quantityRaw, setQuantityRaw] = useState('1')
  const [purchaseMode, setPurchaseMode] = useState<PurchaseMode>('once')
  const subscribing = purchaseMode === 'subscribe'

  const pricingTypes = Array.from(new Set(variants.map(v => v.pricing_type || 'unit')))
  const hasMultipleModes = pricingTypes.length > 1

  const [selectedMode, setSelectedMode] = useState<string>(() => {
    if (variants.length === 0) return 'unit'
    if (initialSkuParam) {
      const variantMatch = variants.find(v => v.sku === initialSkuParam)
      if (variantMatch) return variantMatch.pricing_type || 'unit'
      const subMatch = variants.find(v => v.sub_variants?.some(sv => sv.sku === initialSkuParam))
      if (subMatch) return subMatch.pricing_type || 'unit'
    }
    return pricingTypes[0] || 'unit'
  })

  const modeVariants = variants.filter(v => (v.pricing_type || 'unit') === selectedMode)

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() => {
    if (variants.length === 0) return null
    if (initialSkuParam) {
      const variantMatch = variants.find(v => v.sku === initialSkuParam)
      if (variantMatch) return variantMatch.id
      const subMatch = variants.find(v => v.sub_variants?.some(sv => sv.sku === initialSkuParam))
      if (subMatch) return subMatch.id
    }
    return (firstBuyable(modeVariants) ?? variants[0]).id
  })
  const [selectedSubVariantId, setSelectedSubVariantId] = useState<string | null>(() => {
    if (initialSkuParam) {
      for (const v of variants) {
        const sv = v.sub_variants?.find(s => s.sku === initialSkuParam)
        if (sv) return sv.id
      }
    }
    const initialVariant =
      variants.find(v => {
        if (initialSkuParam && v.sku === initialSkuParam) return true
        return false
      }) ||
      firstBuyable(variants.filter(v => (v.pricing_type || 'unit') === (variants[0]?.pricing_type || 'unit'))) ||
      variants[0]
    const subs = initialVariant?.sub_variants || []
    if (subs.length > 0) {
      const firstActive =
        subs.find(s => s.is_active && s.stock_status !== 'Out of Stock') || subs.find(s => s.is_active) || subs[0]
      return firstActive?.id ?? null
    }
    return null
  })

  const [showAllVariants, setShowAllVariants] = useState(false)
  const [showAllSubVariants, setShowAllSubVariants] = useState(false)

  const hasVariants = variants.length > 0
  const selectedVariant = variants.find(v => v.id === selectedVariantId)

  const modeInitDone = useRef(false)
  useEffect(() => {
    if (!modeInitDone.current) {
      modeInitDone.current = true
      return
    }
    const first = firstBuyable(variants.filter(v => (v.pricing_type || 'unit') === selectedMode))
    if (first) setSelectedVariantId(first.id)
  }, [selectedMode])

  const subVariantInitFromUrl = useRef(true)
  useEffect(() => {
    if (subVariantInitFromUrl.current) {
      subVariantInitFromUrl.current = false
      return
    }
    const v = variants.find(x => x.id === selectedVariantId)
    const subs = v?.sub_variants || []
    if (subs.length > 0) {
      const currentStillValid = subs.find(s => s.id === selectedSubVariantId)
      if (!currentStillValid) {
        const firstActive =
          subs.find(s => s.is_active && s.stock_status !== 'Out of Stock') || subs.find(s => s.is_active) || subs[0]
        setSelectedSubVariantId(firstActive?.id ?? null)
      }
    } else {
      setSelectedSubVariantId(null)
    }
  }, [selectedVariantId])

  useEffect(() => {
    if (!hasVariants || !selectedVariant) return
    const url = new URL(window.location.href)
    const sub = selectedVariant.sub_variants?.find(s => s.id === selectedSubVariantId)
    const skuToShow = sub?.sku || selectedVariant.sku
    url.searchParams.set('sku', skuToShow)
    window.history.replaceState(null, '', url.toString())
  }, [selectedVariantId, selectedSubVariantId, hasVariants, selectedVariant])

  useEffect(() => {
    if (onVariantChange) onVariantChange(selectedVariant ?? null)
  }, [selectedVariantId])

  useEffect(() => {
    onSelectionChange?.(hasVariants ? (selectedVariantId ?? null) : null, hasVariants ? (selectedSubVariantId ?? null) : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVariantId, selectedSubVariantId, hasVariants])

  const selectedSubVariant = selectedVariant?.sub_variants?.find(sv => sv.id === selectedSubVariantId) ?? null
  const optionExtra = optionDelivery(selectedVariant, selectedSubVariant)
  eddDaysRef.current = extraDeliveryDays + optionExtra.extraDays
  const optionDaysInit = useRef(true)
  useEffect(() => {
    if (optionDaysInit.current) {
      optionDaysInit.current = false
      return
    }
    if (selectedPin) pickAddress(selectedPin)
    else resolveEdd(!!user, handlingDays, eddDaysRef.current, undefined, abroad).then(v => v && setEdd(v)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionExtra.extraDays])

  // Show View cart when this product is in the cart. Prefer an exact variant +
  // sub-variant match, but fall back to a product-level match so it still shows
  // when the selected variant differs from what was added (or none is selected yet).
  const productInCart = cartItems.some(ci => ci.product_id === productId)
  const exactInCart = cartItems.some(
    ci =>
      ci.product_id === productId &&
      (ci.variant_id ?? null) === (selectedVariantId ?? null) &&
      (ci.sub_variant_id ?? null) === (selectedSubVariantId ?? null)
  )
  const inCart = exactInCart || productInCart
  const displaySku = hasVariants && selectedVariant ? selectedSubVariant?.sku || selectedVariant.sku : sku

  const gstMultiplier = 1 + (gstPercentage ?? 0) / 100
  // The stored price, as the cart charges it (orders/create). discount_pct is only how it was worked out:
  // MRP less discount_pct can differ, e.g. when an option has its own discount.
  const effectivePrice = round2(
    pickUnitPrice(
      {
        inclusive: selectedSubVariant?.price ?? selectedVariant?.price ?? salePrice ?? basePrice,
        exGst: selectedSubVariant?.price_ex_gst ?? selectedVariant?.price_ex_gst ?? basePriceExGst,
      },
      gstEnabled
    )
  )
  const effectiveMrpRaw = hasVariants
    ? selectedSubVariant?.mrp != null
      ? Number(selectedSubVariant.mrp)
      : selectedVariant?.mrp != null
        ? Number(selectedVariant.mrp)
        : mrp
    : mrp
  // When GST is off the price shown is ex-GST; strip GST from the MRP too so the
  // strike-through comparison and discount % stay on the same (ex-GST) basis.
  const effectiveMrp =
    !gstEnabled && effectiveMrpRaw != null && gstMultiplier > 0
      ? round2(Number(effectiveMrpRaw) / gstMultiplier)
      : effectiveMrpRaw
  // Prior price of the selection, per base unit like the price above it.
  const priorPrice =
    priorPrices == null
      ? undefined
      : shownPrior(
          priorPrices[hasVariants ? priorKey(selectedVariantId, selectedSubVariantId) : priorKey()] ??
            (hasVariants && selectedVariantId ? priorPrices[priorKey(selectedVariantId)] : undefined) ??
            (hasVariants && !selectedVariantId ? priorPrices[priorKey()] : undefined) ??
            null,
          gstEnabled,
          effectivePrice
        )
  const effectiveStock = hasVariants
    ? (selectedSubVariant ? selectedSubVariant.stock_status : selectedVariant?.stock_status) !== 'Out of Stock'
      ? 9999
      : 0
    : stockStatus !== 'Out of Stock'
      ? 9999
      : 0

  const mrpDiscount =
    effectiveMrp && effectiveMrp > effectivePrice
      ? Math.round(((effectiveMrp - effectivePrice) / effectiveMrp) * 100)
      : 0

  const perUnitRate =
    selectedVariant?.pricing_type &&
    selectedVariant.pricing_type !== 'unit' &&
    selectedVariant.numeric_value &&
    selectedVariant.unit
      ? getPerUnitRate(effectivePrice, selectedVariant.numeric_value, selectedVariant.unit, prices.money)
      : null

  const productUnits = digital ? [] : (productUnitsProp ?? [])
  // The selection's units: the most specific level with units of its own, as a whole set (the server's rule).
  const unitSet = unitsInForce(productUnits, selectedVariantId, selectedSubVariantId)
  const sellUnit = unitInForce(productUnits, selectedVariantId, selectedSubVariantId)
  const effectiveUnitKey = sellUnit?.unit ?? 'unit'
  const effectiveUnitLabel = sellUnit?.display_label ?? sellUnit?.unit ?? null

  const isContinuous =
    sellUnit?.dimension === 'length' ||
    sellUnit?.dimension === 'weight' ||
    sellUnit?.dimension === 'area' ||
    sellUnit?.dimension === 'volume'
  const unitFactor = sellUnit?.factor != null ? Number(sellUnit.factor) : 1

  const leafVariantId = hasVariants ? (selectedVariantId ?? null) : null
  const leafSubVariantId = hasVariants ? (selectedSubVariantId ?? null) : null
  const addonOffers: PricedOffer[] = useMemo(
    () =>
      digital
        ? []
        : offersFor(addons ?? [], leafVariantId, leafSubVariantId).map(o => ({ ...o, charged_price: addonChargedPrice(o.price, o.gst_rate, gstEnabled) })),
    [addons, leafVariantId, leafSubVariantId, gstEnabled, digital]
  )
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([])
  useEffect(() => {
    setSelectedAddonIds(ids => {
      const kept = ids.filter(id => addonOffers.some(o => o.id === id))
      return kept.length === ids.length ? ids : kept
    })
  }, [addonOffers])
  const toggleAddon = (id: string) => setSelectedAddonIds(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]))
  const addonMeasured = isContinuous
  const baseUnitLabel = contentLabel(unitSet, sellUnit)
  const showPerBasePrice = unitFactor !== 1
  // The label shown after "Rs. X /". Hide the whole "/ unit" suffix when there
  // is no meaningful per-unit label (generic pieces/units) so we never render a
  // dangling "/". Sold in packs, the price of one says so: "/ pc".
  const perUnitLabel = baseUnitLabel ?? effectiveUnitLabel
  const GENERIC_UNITS = new Set(['unit', 'units', 'pc', 'pcs', 'piece', 'pieces', 'nos', 'no', 'each'])
  const showPerUnit = showPerBasePrice || (!!perUnitLabel && !GENERIC_UNITS.has(String(perUnitLabel).trim().toLowerCase()))
  const qtyStep =
    sellUnit?.dimension === 'count'
      ? 1
      : sellUnit?.qty_step != null
        ? Number(sellUnit.qty_step)
        : isContinuous
          ? 0.001
          : 1
  const qtyMin = sellUnit?.min_qty != null ? Number(sellUnit.min_qty) : 1
  const qtyMax = sellUnit?.max_qty != null ? Number(sellUnit.max_qty) : undefined
  // Input stays at max_qty for Buy Now; Add to Cart is capped by what this line already holds.
  const cartCap = pickerQtyCap(
    qtyMax,
    inCartQuantity(cartItems, {
      productId,
      variantId: selectedVariantId,
      subVariantId: selectedSubVariantId,
      buyMode: effectiveUnitKey,
    }),
    qtyMin
  )
  const addBlocked = cartCap.full || (cartCap.max != null && quantity > cartCap.max)

  useEffect(() => {
    setQuantity(qtyMin)
    setQuantityRaw(String(qtyMin))
  }, [selectedVariantId])

  useEffect(() => {
    const initial = qtyMin
    setQuantity(initial)
    setQuantityRaw(isContinuous ? Number(initial.toFixed(6)).toString() : String(initial))
  }, [effectiveUnitKey])

  useEffect(() => {
    onUnitChange?.(effectiveUnitKey, effectiveUnitLabel ?? null, {
      min: qtyMin,
      max: qtyMax ?? null,
      step: qtyStep,
      factor: unitFactor,
      dimension: sellUnit?.dimension ?? 'count',
    })
  }, [effectiveUnitKey, effectiveUnitLabel, qtyMin, qtyMax, qtyStep, unitFactor, sellUnit?.dimension])

  const selectedOptionName = selectedSubVariant?.sub_variant_name || selectedVariant?.variant_name || null
  const viewedSku = useRef<string | null>(null)
  useEffect(() => {
    if (!displaySku || viewedSku.current === displaySku) return
    viewedSku.current = displaySku
    trackViewItem({ sku: displaySku, name: productName, price: effectivePrice, variant: selectedOptionName }, region?.currency)
  }, [displaySku, productName, effectivePrice, selectedOptionName, region?.currency])

  const handleAddToCart = async (origin?: HTMLElement | null) => {
    if (addBlocked) {
      showToast(capMessage(qtyMax, cartCap.inCart, quantity) ?? t('actions.maxInCart'), 'error')
      return
    }
    setIsAddingToCart(true)
    try {
      if (selectedVariant?.sub_variants && selectedVariant.sub_variants.length > 0 && !selectedSubVariantId) {
        showToast(t('options.selectFirst', { type: selectedVariant.sub_variant_type || t('options.subVariantLower') }), 'error')
        return
      }
      await addToCart(
        productId,
        quantity,
        selectedVariantId || undefined,
        effectiveUnitKey,
        effectiveUnitKey,
        selectedSubVariantId || undefined,
        selectedAddonIds
      )
      fly?.flyToCart(origin ?? null)
      trackAddToCart({
        sku: displaySku,
        name: productName,
        price: effectivePrice,
        quantity,
        variant: selectedOptionName,
      }, region?.currency)
      showToast(t('actions.added'), 'success')
    } catch (error: any) {
      showToast(error.message || t('actions.addFailed'), 'error')
    } finally {
      setIsAddingToCart(false)
    }
  }

  const handleBuyNow = async () => {
    setIsBuyingNow(true)
    if (selectedVariant?.sub_variants && selectedVariant.sub_variants.length > 0 && !selectedSubVariantId) {
      showToast(t('options.selectFirst', { type: selectedVariant.sub_variant_type || t('options.subVariantLower') }), 'error')
      setIsBuyingNow(false)
      return
    }
    try {
      const res = await fetch('/api/checkout/intents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          productId,
          variantId: selectedVariantId || null,
          subVariantId: selectedSubVariantId || null,
          qty: quantity,
          buyMode: effectiveUnitKey,
          buyUnit: effectiveUnitKey,
          ...(selectedAddonIds.length ? { addonIds: selectedAddonIds } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.intent) {
        showToast(data?.error || t('actions.checkoutFailed'), 'error')
        setIsBuyingNow(false)
        return
      }
      router.push(`/checkout/review?intent=${encodeURIComponent(data.intent)}`)
    } catch {
      showToast(t('actions.unreachable'), 'error')
      setIsBuyingNow(false)
    }
  }

  return {
    productId,
    productName,
    variants,
    variantType,
    hasVariants,
    hasMultipleModes,
    pricingTypes,
    selectedMode,
    setSelectedMode,
    modeVariants,
    selectedVariantId,
    setSelectedVariantId,
    selectedSubVariantId,
    setSelectedSubVariantId,
    selectedVariant,
    selectedSubVariant,
    showAllVariants,
    setShowAllVariants,
    showAllSubVariants,
    setShowAllSubVariants,
    gstEnabled,
    gstPercentage,
    effectivePrice,
    effectiveMrp,
    effectiveStock,
    mrpDiscount,
    priorPrice,
    discountPct,
    showPerUnit,
    perUnitLabel,
    showPerBasePrice,
    unitFactor,
    effectiveUnitKey,
    effectiveUnitLabel,
    baseUnitLabel,
    sellUnit,
    quantity,
    quantityRaw,
    setQuantity,
    setQuantityRaw,
    qtyStep,
    qtyMin,
    qtyMax,
    cartCap,
    addBlocked,
    edd,
    optionExtra,
    user,
    selectedPin,
    addresses,
    showAddressPicker,
    setShowAddressPicker,
    addressPickerRef,
    pickAddress,
    isCodAllowed,
    digital,
    delivered,
    alreadyOwned,
    vaultUrl,
    isSubscription,
    subscriptionIntervals,
    purchaseMode,
    setPurchaseMode,
    subscribing,
    is_active,
    launchDate,
    isPreLaunch,
    isDiscontinued,
    inCart,
    isAddingToCart,
    isBuyingNow,
    handleAddToCart,
    handleBuyNow,
    stickyImage,
    addonOffers,
    selectedAddonIds,
    toggleAddon,
    addonMeasured,
    addonsPlaced,
  }
}

export type ProductPurchase = ReturnType<typeof useProductPurchase>
export type VariantPickerStyle = 'buttons' | 'swatches' | 'dropdown'

const OPTION_CLS = (selected: boolean, inStock: boolean) =>
  `ui-btn min-h-11 max-md:min-h-control px-4 py-2 max-md:py-1.5 rounded-lg text-sm font-medium border transition-colors ${
    selected
      ? 'bg-accent-500 text-white border-accent-500'
      : inStock
        ? 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-accent-400'
        : 'bg-surface-secondary text-foreground-muted border-dashed border-border-default hover:border-accent-400'
  }`

const SWATCH_CLS = (selected: boolean, inStock: boolean) =>
  `ui-btn inline-flex items-center gap-2 min-h-[44px] max-md:min-h-control ps-1 pe-3 py-1 rounded-full text-sm font-medium border-2 transition-colors ${
    selected ? 'border-accent-500 text-foreground' : 'border-border-default text-foreground-secondary hover:border-accent-400'
  } ${inStock ? '' : 'opacity-60'}`

const SELECT_CLS =
  'flex items-center justify-between text-start w-full min-w-[12rem] min-h-[44px] max-md:min-h-control px-3 py-2 rounded-lg border border-border-default bg-surface-elevated text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary-500'

interface OptionItem {
  id: string
  name: string
  inStock: boolean
  image?: string | null
}

/** One row of choices (variants or sub-variants) in the chosen style. */
function OptionChoices({
  items,
  selectedId,
  onSelect,
  style,
  label,
  showAll,
  setShowAll,
}: {
  items: OptionItem[]
  selectedId: string | null
  onSelect: (id: string) => void
  style: VariantPickerStyle
  label: string
  showAll: boolean
  setShowAll: (fn: (s: boolean) => boolean) => void
}) {
  const t = useTranslations('storefront.product.options')
  const locale = useLocale()
  const soldOut = (name: string) => t('nameOutOfStock', { name: ownWayText(name, locale) })
  if (style === 'dropdown') {
    return (
      <Select
        aria-label={label}
        className="w-full sm:w-fit"
        triggerClassName={`ui-input ${SELECT_CLS}`}
        value={selectedId ?? ''}
        onChange={onSelect}
        options={items.map(o => ({ value: o.id, label: o.inStock ? o.name : soldOut(o.name) }))}
        searchable={items.length >= SEARCH_FROM}
      />
    )
  }
  const selectedHiddenIndex = items.findIndex(o => o.id === selectedId)
  const mustExpand = !showAll && selectedHiddenIndex >= VARIANT_COLLAPSE_LIMIT
  const collapsed = !showAll && !mustExpand && items.length > VARIANT_COLLAPSE_LIMIT
  const visible = collapsed ? items.slice(0, VARIANT_COLLAPSE_LIMIT) : items
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {visible.map(o =>
          style === 'swatches' ? (
            // phone-controls: keep (SWATCH_CLS has the size)
            <button
              key={o.id}
              type="button"
              onClick={() => onSelect(o.id)}
              aria-pressed={selectedId === o.id}
              className={SWATCH_CLS(selectedId === o.id, o.inStock)}
            >
              {o.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={o.image} alt="" className="w-8 h-8 rounded-full object-cover border border-border-default" />
              ) : (
                <span className="w-8 h-8 rounded-full bg-surface-secondary border border-border-default flex items-center justify-center text-xs font-semibold">
                  {o.name.slice(0, 2)}
                </span>
              )}
              <bdi>{o.name}</bdi>
              {!o.inStock && <span className="sr-only">{` ${t('outOfStockTag')}`}</span>}
            </button>
          ) : (
            // phone-controls: keep (OPTION_CLS has the size)
            <button key={o.id} type="button" onClick={() => onSelect(o.id)} className={OPTION_CLS(selectedId === o.id, o.inStock)}>
              {o.inStock ? <bdi>{o.name}</bdi> : soldOut(o.name)}
            </button>
          )
        )}
      </div>
      {items.length > VARIANT_COLLAPSE_LIMIT && (
        <button
          type="button"
          onClick={() => setShowAll(s => !s)}
          className="mt-2 inline-flex items-center gap-1 min-h-11 md:min-h-0 text-sm font-medium text-accent-600 dark:text-accent-400 hover:text-accent-700 transition-colors"
        >
          {showAll ? t('showFewer') : t('showAll', { count: items.length })}
          <svg
            className={`w-4 h-4 transition-transform ${showAll ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      )}
    </>
  )
}

/** The buy-by modes, variants and sub-variants; nothing for a product without variants. */
export function PurchaseOptions({ s, style = 'buttons' }: { s: ProductPurchase; style?: VariantPickerStyle }) {
  const t = useTranslations('storefront.product.options')
  if (!s.hasVariants) return null
  const { variants, variantType, selectedMode, selectedVariant } = s
  const rawType = variants.find(v => v.variant_type)?.variant_type || variantType || 'Variant'
  // 'Variant' is the built-in default; any other type name is the store's own.
  const typeLabel = rawType === 'Variant' ? t('variant') : rawType
  const label =
    s.hasMultipleModes && selectedMode !== 'unit'
      ? selectedMode === 'weight'
        ? t('selectWeight')
        : t('selectLength')
      : t('select', { type: typeLabel })
  const subs = selectedVariant?.sub_variants ?? []
  const subLabel = subs.length > 0 ? t('select', { type: selectedVariant!.sub_variant_type || t('subVariant') }) : ''
  return (
    <div id={PDP_OPTIONS_ID} className="space-y-3">
      {s.hasMultipleModes && (
        <div>
          <label className="block text-sm font-medium text-foreground-secondary mb-2">{t('buyBy')}</label>
          <div className="flex flex-wrap gap-2">
            {s.pricingTypes.map(pt => (
              <button
                key={pt}
                type="button"
                onClick={() => s.setSelectedMode(pt)}
                className={`ui-btn min-h-11 max-md:min-h-control px-4 py-2 max-md:py-1.5 rounded-lg text-sm font-semibold border transition-colors ${
                  selectedMode === pt
                    ? 'bg-primary-600 text-white border-primary-600'
                    : 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-primary-400'
                }`}
              >
                {MODE_LABELS[pt] ? t(MODE_LABELS[pt]) : pt}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-foreground-secondary mb-2">{label}</label>
        <OptionChoices
          items={s.modeVariants.map(v => ({
            id: v.id,
            name: v.variant_name,
            inStock: v.stock_status !== 'Out of Stock',
            image: v.variant_images?.[0]?.thumbnail_url || v.variant_images?.[0]?.image_url || null,
          }))}
          selectedId={s.selectedVariantId}
          onSelect={s.setSelectedVariantId}
          style={style}
          label={label}
          showAll={s.showAllVariants}
          setShowAll={s.setShowAllVariants}
        />
      </div>

      {subs.length > 0 && (
        <div>
          <label className="block text-sm font-medium text-foreground-secondary mb-2">{subLabel}</label>
          <OptionChoices
            items={subs.map(sv => ({ id: sv.id, name: sv.sub_variant_name, inStock: sv.stock_status !== 'Out of Stock' }))}
            selectedId={s.selectedSubVariantId}
            onSelect={s.setSelectedSubVariantId}
            style={style}
            label={subLabel}
            showAll={s.showAllSubVariants}
            setShowAll={s.setShowAllSubVariants}
          />
        </div>
      )}
    </div>
  )
}

/** The live price for the selection; `compact` is the price and what a pack holds, without the total and savings. */
export function PurchasePrice({ s, compact = false }: { s: ProductPurchase; compact?: boolean }) {
  const t = useTranslations('storefront.product.price')
  const tp = useTranslations('storefront.product')
  const prices = useShopperPrices()
  const priceText = (n: number) => prices.amount(n, amount => t('rupees', { amount }))
  const { deliveryExtra } = useStoreConfig()
  const { effectivePrice, effectiveMrp, effectiveUnitLabel, unitFactor, quantity, mrpDiscount } = s
  const packPrice = sellingUnitPrice(effectivePrice, unitFactor)
  const priceLine = (
    <div className={compact ? 'flex items-baseline gap-2 flex-wrap' : 'flex items-baseline gap-2 flex-wrap mb-1'}>
      <span className="text-4xl font-bold text-primary-600 dark:text-primary-400">{priceText(effectivePrice)}</span>
      {s.showPerUnit && (
        <span className="text-sm text-foreground-secondary">
          / <UnitLabel label={s.perUnitLabel} />
        </span>
      )}
      {effectiveMrp && effectiveMrp > effectivePrice && (
        <span className="text-xl text-foreground-muted line-through">{priceText(effectiveMrp)}</span>
      )}
      {compact && mrpDiscount > 0 && (
        <span className="ui-badge bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400 px-3 py-1 rounded-full text-sm font-semibold">
          {t('off', { percent: mrpDiscount })}
        </span>
      )}
    </div>
  )
  const prior = announcesReduction(effectivePrice, effectiveMrp, s.discountPct) ? (
    <PriorPriceNote prior={s.priorPrice} className={compact ? 'mt-1' : 'mb-2'} />
  ) : null
  // Selling unit price (e.g. per pair/box) and what the unit holds, on its own line
  const pack = s.showPerBasePrice ? (
    <div className={compact ? 'mt-1' : 'mb-1'}>
      <span className="text-base font-semibold text-foreground">
        {priceText(packPrice)}{' '}
        / <UnitLabel label={effectiveUnitLabel} />
      </span>
      <span className="text-xs text-foreground-muted ms-2">
        (1 <UnitLabel label={effectiveUnitLabel} /> = {prices.number(unitFactor, { maximumFractionDigits: 6 })}{' '}
        <UnitLabel label={s.baseUnitLabel ?? effectiveUnitLabel} /> × {priceText(effectivePrice)})
      </span>
    </div>
  ) : null
  if (compact) {
    if (!prior && !pack && !deliveryExtra) return priceLine
    return (
      <div>
        {priceLine}
        {prior}
        {pack}
        {deliveryExtra && <TaxNote onTop digital={!s.delivered} className="mt-1 text-xs text-foreground-muted" />}
      </div>
    )
  }
  return (
    <div className="ui-card bg-surface rounded-lg p-6">
      {/* Big orange = base unit price (per m, per kg, per pc etc.) */}
      {priceLine}
      {prior}
      {pack}

      {/* Total = selling unit price × qty */}
      <div className="flex items-center gap-2 mb-2">
        <span className="text-sm text-foreground-secondary">
          {/* Without a selling unit the count is of items: the unit's place would stay empty. */}
          {effectiveUnitLabel
            ? t.rich('total', { quantity, unit: () => <UnitLabel label={effectiveUnitLabel} /> })
            : tp('bundle.total', { count: quantity })}
        </span>
        <span className="text-base font-semibold text-foreground">
          {priceText(packPrice * quantity)}
        </span>
      </div>

      {mrpDiscount > 0 && (
        <div className="flex items-center gap-2 mb-2">
          <span className="ui-badge bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400 px-3 py-1 rounded-full text-sm font-semibold">
            {t('off', { percent: mrpDiscount })}
          </span>
          <span className="text-sm text-foreground-secondary">
            {prices.amount(sellingUnitPrice(effectiveMrp! - effectivePrice, unitFactor) * quantity, amount => t('youSave', { amount }), amount => t('youSaveAmount', { amount }))}
          </span>
        </div>
      )}
      {s.gstEnabled && (
        <p className="text-xs text-foreground-muted">
          {s.gstPercentage ? t('inclTaxesRate', { rate: s.gstPercentage }) : t('inclTaxes')}
        </p>
      )}
      <TaxNote onTop digital={!s.delivered} className="text-xs text-foreground-muted" />
    </div>
  )
}

/** Stock, delivery date and the quantity input for the selection. */
export function PurchaseQuantity({ s, stock = true }: { s: ProductPurchase; stock?: boolean }) {
  const t = useTranslations('storefront.product')
  const locale = useLocale()
  const { effectiveStock, effectiveUnitLabel, effectiveUnitKey, edd, user, selectedPin, addresses } = s
  // A subscription counts per cycle in its own box, and a download is one: no amount to choose here.
  const counted = !s.subscribing && !s.digital
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 mb-2">
        {counted && (
          <label className="min-w-0 text-sm font-medium text-foreground-secondary">
            {t('quantity.label')}
            {effectiveUnitLabel && effectiveUnitKey !== 'unit' ? (
              <>
                {' '}
                (<UnitLabel label={effectiveUnitLabel} />)
              </>
            ) : (
              ''
            )}
          </label>
        )}
        {stock && (
          <div className={`min-w-0 max-w-full ${counted ? 'ms-auto text-end' : ''}`}>
            {effectiveStock > 0 ? (
              <div className={`flex items-center gap-2 flex-wrap ${counted ? 'justify-end' : ''}`}>
                <div className="flex items-center gap-1.5">
                  <svg className="w-5 h-5 text-green-600 dark:text-green-400" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <span className="text-green-700 dark:text-green-400 font-semibold">{t('stock.inStock')}</span>
                </div>
                {s.isCodAllowed && (
                  <span className="ui-badge text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1.5 py-0.5 rounded-full whitespace-nowrap">
                    COD
                  </span>
                )}
              </div>
            ) : (
              <div className={`flex items-center gap-2 ${counted ? 'justify-end' : ''}`}>
                <svg className="w-5 h-5 text-red-600 dark:text-red-400" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                    clipRule="evenodd"
                  />
                </svg>
                <span className="text-red-700 dark:text-red-400 font-semibold">{t('stock.outOfStock')}</span>
              </div>
            )}
            {edd && effectiveStock > 0 && (
              <div className="relative">
                <p className="text-xs text-foreground-secondary">
                  <span className="whitespace-nowrap">
                    {t.rich('delivery.deliverBy', {
                      date: formatDate(`${edd}T12:00:00Z`, locale, { day: 'numeric', month: 'short' }, 'UTC'),
                      b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                    })}
                  </span>
                  {user && selectedPin && (
                    <span className="whitespace-nowrap">
                      {' '}
                      · <span className="font-medium">{selectedPin}</span>
                      {addresses.length > 0 && (
                        <button
                          ref={s.addressPickerRef}
                          type="button"
                          onClick={() => s.setShowAddressPicker(v => !v)}
                          className="ms-1 text-primary-600 dark:text-primary-400 underline underline-offset-2 hover:no-underline"
                        >
                          {t('delivery.change')}
                        </button>
                      )}
                    </span>
                  )}
                </p>
                <Popover
                  open={s.showAddressPicker}
                  anchor={s.addressPickerRef}
                  placement="bottom-end"
                  onDismiss={() => s.setShowAddressPicker(false)}
                  className="ui-raised w-64 max-w-[calc(100vw-1rem)] bg-surface-elevated border border-border-default rounded-lg shadow-lg py-1"
                >
                    {addresses.map((a, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => s.pickAddress(a.postal_code)}
                        className="w-full min-h-11 md:min-h-0 text-start px-3 py-2 hover:bg-surface-secondary text-xs break-words"
                      >
                        <span className="font-medium block">{a.full_name}</span>
                        <span className="text-foreground-secondary">
                          <bdi>{addressCountry(a) === 'IN' ? <>{a.city}, {a.state} – {a.postal_code}</> : localityLine(a)}</bdi>
                        </span>
                      </button>
                    ))}
                </Popover>
              </div>
            )}
          </div>
        )}
      </div>
      {stock && effectiveStock > 0 && !s.digital && <OptionDeliveryNote days={s.optionExtra.extraDays} charge={s.optionExtra.extraCharge} className={`-mt-1 mb-2 space-y-0.5 text-xs text-foreground-secondary ${counted ? 'text-end' : ''}`} />}
      {counted && (
        <QuantityInput
          dimension={s.sellUnit?.dimension ?? 'count'}
          quantity={s.quantity}
          quantityRaw={s.quantityRaw}
          unitLabel={effectiveUnitLabel}
          unitKey={effectiveUnitKey}
          effectiveStock={effectiveStock}
          qtyStep={s.qtyStep}
          qtyMin={s.qtyMin}
          qtyMax={s.qtyMax}
          onChange={(qty, raw) => {
            s.setQuantity(qty)
            s.setQuantityRaw(raw)
          }}
        />
      )}
      {counted && <InCartQtyHint cap={s.cartCap} unitLabel={effectiveUnitLabel} adding={s.quantity} />}
    </div>
  )
}

/** Coming-soon and discontinued notices. */
export function PurchaseNotices({ s }: { s: ProductPurchase }) {
  const t = useTranslations('storefront.product.notices')
  const fmt = useStoreFormatters()
  return (
    <>
      {s.isPreLaunch && s.launchDate && (
        <div className="text-sm text-amber-600 dark:text-amber-400 font-medium py-2 px-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg">
          {t('comingSoon', { date: fmt.date(calendarDay(s.launchDate), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) })}
        </div>
      )}
      {s.isDiscontinued && (
        <div className="text-sm text-foreground-muted font-medium py-2 px-3 bg-surface-secondary rounded-lg">
          {t('discontinued')}
        </div>
      )}
    </>
  )
}

/** Paid services and warranty plans for the chosen variant. */
/** The services / warranty picker; `placed` is the ProductAddons part itself, else it yields to one on the page. */
export function PurchaseAddons({
  s,
  placed = false,
  layout,
  show,
  total,
  className,
}: {
  s: ProductPurchase
  placed?: boolean
  layout?: AddonLayout
  show?: AddonShow
  total?: boolean
  className?: string
}) {
  if (s.purchaseMode === 'subscribe' || (s.addonsPlaced && !placed)) return null
  return (
    <AddonChoices
      offers={s.addonOffers}
      selected={s.selectedAddonIds}
      onToggle={s.toggleAddon}
      quantity={s.quantity}
      measured={s.addonMeasured}
      layout={layout}
      show={show}
      total={total}
      className={className}
    />
  )
}

/** Buy once / subscribe, for subscription products. */
export function PurchaseSubscribe({ s }: { s: ProductPurchase }) {
  const t = useTranslations('storefront.product.options')
  if (s.alreadyOwned) return null
  const { selectedVariant } = s
  return (
    <SubscribeOption
      productId={s.productId}
      variantId={s.selectedVariantId}
      subVariantId={s.selectedSubVariantId}
      isSubscription={s.isSubscription}
      intervals={s.subscriptionIntervals}
      digital={s.digital}
      mode={s.purchaseMode}
      onModeChange={s.setPurchaseMode}
      disabled={!s.is_active || s.isPreLaunch || s.isDiscontinued}
      needsChoice={
        s.hasVariants && !selectedVariant
          ? t('subscribeChoose')
          : !!selectedVariant?.sub_variants?.length && !s.selectedSubVariantId
            ? t('subscribeChooseType', { type: selectedVariant.sub_variant_type || t('subVariantLower') })
            : null
      }
    />
  )
}

const BUY_CLS =
  'ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-4 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] hover:shadow-lg'
const ADD_CLS =
  'ui-btn w-full bg-primary-600 hover:bg-primary-700 text-white px-6 py-4 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] hover:shadow-lg'
const CART_PATH =
  'M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z'

export function BuyNowButton({ s, label }: { s: ProductPurchase; label?: string }) {
  const t = useTranslations('storefront.product.actions')
  return (
    <button
      onClick={s.handleBuyNow}
      disabled={!s.is_active || s.effectiveStock === 0 || s.isBuyingNow || s.isPreLaunch || s.isDiscontinued}
      className={BUY_CLS}
    >
      {s.isBuyingNow ? (
        <>
          <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
          {t('processing')}
        </>
      ) : (
        <>
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          {label ?? t('buyNow')}
        </>
      )}
    </button>
  )
}

export function AddToCartButton({ s, label }: { s: ProductPurchase; label?: string }) {
  const t = useTranslations('storefront.product.actions')
  return (
    <button
      onClick={e => s.handleAddToCart(e.currentTarget)}
      disabled={!s.is_active || s.effectiveStock === 0 || s.isAddingToCart || s.isPreLaunch || s.isDiscontinued || s.addBlocked}
      className={ADD_CLS}
    >
      {s.isAddingToCart ? (
        <>
          <div className="animate-spin w-5 h-5 border-2 border-current border-t-transparent rounded-full" />
          {t('adding')}
        </>
      ) : (
        <>
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={CART_PATH} />
          </svg>
          {s.cartCap.full ? t('maxInCart') : (label ?? t('addToCart'))}
        </>
      )}
    </button>
  )
}

export function ViewCartLink() {
  const t = useTranslations('storefront.product.actions')
  const localize = useLocalizedHref()
  return (
    <a
      href={localize('/cart')}
      className="ui-btn w-full border border-primary-600 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-900/20 px-6 py-4 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
    >
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={CART_PATH} />
      </svg>
      {t('viewCart')}
    </a>
  )
}

/**
 * The buy buttons (the sticky bar watches this box). `buyNow: 'digital'` shows Buy Now only for digital products,
 * where it replaces Add to Cart; a separate Buy Now part covers the rest.
 */
export function PurchaseButtons({
  s,
  buyNow = true,
  viewCart = true,
  addLabel,
  buyLabel,
}: {
  s: ProductPurchase
  buyNow?: boolean | 'digital'
  viewCart?: boolean
  addLabel?: string
  buyLabel?: string
}) {
  const t = useTranslations('storefront.product.actions')
  const showBuy = buyNow === 'digital' ? s.digital : buyNow
  return (
    <div id={PDP_BUY_BUTTONS_ID} className="space-y-3">
      {s.subscribing && !s.alreadyOwned ? null : s.alreadyOwned ? (
        <a
          href={s.vaultUrl || '/api/vault/handoff'}
          target="_blank"
          rel="noopener noreferrer"
          className="ui-btn w-full bg-primary-600 hover:bg-primary-700 text-white px-6 py-4 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          {t('openVault')}
        </a>
      ) : (
        <>
          {showBuy && <BuyNowButton s={s} label={buyLabel} />}
          {!s.digital && <AddToCartButton s={s} label={addLabel} />}
          {viewCart && s.inCart && !s.digital && <ViewCartLink />}
        </>
      )}
    </div>
  )
}

/** The slim bottom bar shown once the buy buttons scroll away. */
export function PurchaseStickyBar({ s }: { s: ProductPurchase }) {
  const { selectedVariant, digital } = s
  return (
    <StickyAddToCartBar
      name={s.productName}
      image={selectedVariant?.variant_images?.[0]?.thumbnail_url || s.stickyImage}
      quantity={s.quantity}
      adding={digital ? s.isBuyingNow : s.isAddingToCart}
      onAdd={digital ? s.handleBuyNow : s.handleAddToCart}
      buyNow={digital}
      price={s.effectivePrice}
      mrp={s.effectiveMrp}
      prior={s.priorPrice}
      unitLabel={s.showPerUnit ? s.perUnitLabel : null}
      action={stickyBarAction({
        purchasable: s.is_active && !s.isPreLaunch && !s.isDiscontinued && !(digital && s.alreadyOwned),
        hasVariants: s.hasVariants,
        variants: s.variants,
        selectionInStock: s.effectiveStock > 0,
        needsChoice: !selectedVariant || (!!selectedVariant.sub_variants?.length && !s.selectedSubVariantId),
      })}
    />
  )
}

/** The product page's purchase column: options, price, quantity and the buy buttons. */
export default function ProductActions({ s }: { s: ProductPurchase }) {
  return (
    <div className="space-y-4">
      <PurchaseOptions s={s} />
      <PurchasePrice s={s} />
      <PurchaseQuantity s={s} />
      <PurchaseAddons s={s} />
      <PurchaseNotices s={s} />
      <PurchaseSubscribe s={s} />
      <PurchaseButtons s={s} />
      <PurchaseStickyBar s={s} />
    </div>
  )
}
