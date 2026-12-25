import { query, queryMany } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import {
  packIntoCartons,
  fallbackShippingRate,
  ShipmentItem,
  CARTON_MAX_WEIGHT_GRAMS,
} from '@/lib/shipping/shipping'
import { getDeliverySettings, applyDeliveryRules } from '@/lib/shipping/delivery-settings'
import { getBusinessValues, type BusinessValues } from '@/lib/catalog/site-controls'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import { defaultProvider, enabledProviders, type DeliveryProvider } from '@/lib/shipping/providers'
import { piecesPerUnit } from '@/lib/catalog/unit-factor'
import { attachPackSpecs } from '@/lib/packing/boxes'
import { orderOptionCharge } from '@/lib/shipping/option-delivery'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { zoneCharge, zoneFor, type ShippingRefusal } from '@/lib/shipping/zones'
import { loadShippingZones } from '@/lib/shipping/zones-load'

export interface RateBreakdown {
  charge: number
  codFee: number
  totalCharge: number
  zone: string
  /** A carrier id (coded or a registry courier's slug) or how the rate was set otherwise. */
  source: string
  chargedWeightGrams: number
  cartonCount: number
  cartons?: { weightGrams: number; charge: number; zone: string }[]
  freeShippingThreshold?: number
  // Delhivery pincode serviceability for the destination. serviceable=false means the
  // carrier does not deliver here at all — checkout must block, never quote a charge.
  serviceable: boolean
  serviceCod?: boolean
  servicePrepaid?: boolean
  serviceError?: string
  // Set when the cart holds digital lines. Digital lines never ship: they are excluded from
  // weight and serviceability, and an all-digital cart quotes 0 without calling the carrier.
  hasDigital?: boolean
  digitalOnly?: boolean
  /** Extra delivery charge of the lines' variants / sub-variants, already inside charge and totalCharge. */
  optionCharge?: number
  /** Outside India, when serviceable is false: why the store's zones can't ship the order. */
  refusal?: ShippingRefusal
  /** Outside India: the matched zone's delivery time, when it has one. */
  transitDaysMin?: number | null
  transitDaysMax?: number | null
}

export interface RateInput {
  destinationPin: string
  cartItems: Array<{ productId?: string; variantId?: string | null; subVariantId?: string | null; quantity?: number; buyUnit?: string | null }>
  /** Subtotal of the PHYSICAL lines (digital lines don't count towards the free-shipping threshold). */
  subtotal?: number
  isCod?: boolean
  /** The address's country code, for a store outside India; its own country when missing. India ignores it. */
  country?: string | null
}

// Ship-from pincode is the tenant's default pickup warehouse pin; fall back to the
// configured origin pincode (env-defaulted) when no warehouse matches.
async function resolveOriginPin(provider: DeliveryProvider, defaultOriginPin: string, pickupLocationName: string): Promise<string> {
  const locations = await provider.pickupLocations.list().catch(() => [])
  const match = locations.find(l => l.name === pickupLocationName) ?? locations[0]
  return match?.pin || defaultOriginPin
}

// A product/variant's shipping weight. Missing/0/NaN -> defaultProductWeightG; in India a real but very
// low weight (<= 50g) -> defaultWeightG, so under-weighed items price against a realistic parcel. Abroad
// (asWeighed) a weight that is set counts as it is: twelve 5 g stickers weigh 60 g.
function resolveShipWeight(raw: unknown, bv: BusinessValues, asWeighed = false): number {
  const w = parseFloat(String(raw))
  if (!Number.isFinite(w) || w <= 0) return bv.defaultProductWeightG
  if (w <= 50 && !asWeighed) return bv.defaultWeightG
  return w
}

/**
 * The one place that decides which unit a line's quantity is weighed in. Abroad it is the unit bought, so a box of 10
 * weighs ten pieces; India weighs the default unit, as it always has, whatever unit a caller sends.
 */
function weighedLines(lines: RateInput['cartItems'], region: StoreRegion): RateInput['cartItems'] {
  return region.isIndia ? (lines || []).map(l => ({ ...l, buyUnit: undefined })) : lines
}

/** Abroad: the parcel's weight in grams, as the store's zones price it. Throws when no line resolves. */
export async function zoneParcelGrams(lines: RateInput['cartItems'], bv: BusinessValues): Promise<number> {
  const items = await loadShipmentItems(lines, bv, { asWeighed: true })
  return items.reduce((s, i) => s + i.weightGrams * i.quantity, 0)
}

export async function computeShippingRate(input: RateInput): Promise<RateBreakdown> {
  const items = input.cartItems || []
  const productIds = [...new Set(items.map(i => i.productId).filter((id): id is string => !!id))]
  const digitalRes =
    productIds.length > 0
      ? await query<{ id: string }>(
          `SELECT id::text AS id FROM products WHERE id = ANY($1::uuid[]) AND is_digital = TRUE`,
          [productIds]
        )
      : null
  const digitalIds = new Set((digitalRes?.rows ?? []).map(r => r.id))
  if (digitalIds.size === 0) return withOptionCharge(await computePhysicalShippingRate(input), items)

  const physical = items.filter(i => !(i.productId && digitalIds.has(i.productId)))
  if (physical.length === 0) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: '',
      source: 'free',
      chargedWeightGrams: 0,
      cartonCount: 0,
      serviceable: true,
      serviceCod: false,
      servicePrepaid: true,
      hasDigital: true,
      digitalOnly: true,
    }
  }
  const rate = await computePhysicalShippingRate({ ...input, cartItems: physical })
  return withOptionCharge({ ...rate, hasDigital: true, digitalOnly: false }, physical)
}

// Added after the delivery rules and the min/max clamp: free delivery and the cap never waive it.
async function withOptionCharge(rate: RateBreakdown, lines: RateInput['cartItems']): Promise<RateBreakdown> {
  if (!rate.serviceable) return rate
  const options = await loadOptionDelivery(lines)
  const extra = orderOptionCharge(lines.map((l, k) => ({ variantId: l.variantId, subVariantId: l.subVariantId, option: options[k] })))
  if (!(extra > 0)) return rate
  return { ...rate, charge: round2(rate.charge + extra), totalCharge: round2(rate.totalCharge + extra), optionCharge: extra }
}

// Outside India the store's own zones price the parcel, in its currency: no carrier is asked, and the delivery settings,
// COD fee and min/max charge (all Indian) don't apply. The zone's price is final, 0 included.
async function computeZoneShippingRate(input: RateInput, region: StoreRegion): Promise<RateBreakdown> {
  const weightGrams = await zoneParcelGrams(input.cartItems, await getBusinessValues())
  const found = zoneFor(await loadShippingZones(), String(input.country || region.country), String(input.destinationPin ?? ''))
  const priced = found.zone
    ? zoneCharge(found.zone, { weightGrams, subtotal: typeof input.subtotal === 'number' ? input.subtotal : 0, currency: region.currency })
    : null
  if (!found.zone || !priced) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: found.zone?.name ?? '',
      source: 'unserviceable',
      chargedWeightGrams: weightGrams,
      cartonCount: 0,
      serviceable: false,
      serviceCod: false,
      servicePrepaid: false,
      refusal: found.zone ? 'weight' : found.miss,
    }
  }
  const result: RateBreakdown = {
    charge: priced.charge,
    codFee: 0,
    totalCharge: priced.charge,
    zone: found.zone.name,
    source: priced.free ? 'free_threshold' : 'zone',
    chargedWeightGrams: weightGrams,
    cartonCount: 0,
    serviceable: true,
    serviceCod: false,
    servicePrepaid: true,
    transitDaysMin: found.zone.transitDaysMin,
    transitDaysMax: found.zone.transitDaysMax,
  }
  if (found.zone.freeThreshold != null && found.zone.freeThreshold > 0) result.freeShippingThreshold = found.zone.freeThreshold
  return result
}

async function computePhysicalShippingRate(input: RateInput): Promise<RateBreakdown> {
  // The carrier lookups below read the region before anything else anyway, so India's queries keep their order.
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const cartItems = weighedLines(input.cartItems, region)
  if (!region.isIndia) return computeZoneShippingRate({ ...input, cartItems }, region)
  const { destinationPin, subtotal, isCod } = input
  const provider = await defaultProvider()
  const usable = await enabledProviders().catch(() => null)
  const hasCreds = (usable ?? []).some(p => p.id === provider.id)
  const bv = await getBusinessValues()
  const originPin = await resolveOriginPin(provider, bv.delhiveryOriginPincode, bv.pickupLocation)

  const shipmentItems = await loadShipmentItems(cartItems, bv)

  // Delhivery serviceability gate. The invoice/charges endpoint returns a rate even for
  // pincodes the carrier does not deliver to (that is how an order to 789171 slipped
  // through), so serviceability must be checked explicitly here — never quote or let an
  // order proceed to an unserviceable destination.
  const service = await provider.serviceability(
    destinationPin,
    { originPin, cod: !!isCod, weightKg: Math.max(0.1, shipmentItems.reduce((n, i) => n + i.weightGrams * i.quantity, 0) / 1000) },
    getCurrentTenantId() ?? undefined
  )
  if (!service.serviceable) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: '',
      // No courier can book for the store at all: no other address would do, so checkout says the store can't deliver.
      source: usable?.length === 0 ? 'no_courier' : 'unserviceable',
      chargedWeightGrams: 0,
      cartonCount: 0,
      serviceable: false,
      serviceCod: false,
      servicePrepaid: false,
      serviceError: service.error,
    }
  }

  const deliverySettings = await getDeliverySettings()
  const totalWeightGrams = shipmentItems.reduce((s, i) => s + i.weightGrams * i.quantity, 0)
  const freeCeilingKg = deliverySettings.freeWeightCeilingKg > 0 ? deliverySettings.freeWeightCeilingKg : 3

  if (!deliverySettings.enabled) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: 'Free',
      source: 'admin_disabled',
      chargedWeightGrams: totalWeightGrams,
      cartonCount: 0,
      serviceable: true,
      serviceCod: service.cod,
      servicePrepaid: service.prepaid,
    }
  }

  if (
    deliverySettings.freeThreshold > 0 &&
    typeof subtotal === 'number' &&
    subtotal >= deliverySettings.freeThreshold &&
    totalWeightGrams / 1000 < freeCeilingKg
  ) {
    return {
      charge: 0,
      codFee: 0,
      totalCharge: 0,
      zone: 'Free',
      source: 'free_threshold',
      chargedWeightGrams: totalWeightGrams,
      cartonCount: 0,
      freeShippingThreshold: deliverySettings.freeThreshold,
      serviceable: true,
      serviceCod: service.cod,
      servicePrepaid: service.prepaid,
    }
  }

  const cartons = packIntoCartons(shipmentItems, CARTON_MAX_WEIGHT_GRAMS)

  let totalCharge = 0
  let totalChargedWeight = 0
  let zone = ''
  let source: RateBreakdown['source'] = provider.id
  const cartonBreakdown: RateBreakdown['cartons'] = []

  // An admin per-kg rate replaces the carrier quote outright, so skip the per-carton API calls
  // rather than paying for a rate that gets discarded.
  const usingRateOverride = deliverySettings.ratePerKg > 0

  if (usingRateOverride) {
    // Per-carton charges here are presentational only. applyDeliveryRules recomputes the
    // authoritative total from the summed charged weight, so summing these rounded shares
    // into totalCharge would let per-carton rounding drift off that total.
    source = 'rate_per_kg'
    for (const c of cartons) {
      totalChargedWeight += c.chargedWeightGrams
      cartonBreakdown.push({
        weightGrams: c.chargedWeightGrams,
        charge: round2(deliverySettings.ratePerKg * (c.chargedWeightGrams / 1000)),
        zone: '',
      })
    }
  } else if (hasCreds) {
    try {
      for (const c of cartons) {
        const r = await provider.quoteRate({
          destinationPin,
          originPin,
          cod: !!isCod,
          chargedWeightGrams: c.chargedWeightGrams,
          actualWeightGrams: c.actualWeightGrams,
          lengthCm: c.length_cm,
          breadthCm: c.breadth_cm,
          heightCm: c.height_cm,
        })
        totalCharge += r.charge
        totalChargedWeight += r.chargedWeightGrams
        zone = r.zone || zone
        cartonBreakdown.push({ weightGrams: c.chargedWeightGrams, charge: r.charge, zone: r.zone })
      }
    } catch {
      source = 'fallback'
      totalCharge = 0
      totalChargedWeight = 0
      cartonBreakdown.length = 0
    }
  } else {
    source = 'fallback'
  }

  if (source === 'fallback') {
    for (const c of cartons) {
      const r = fallbackShippingRate({
        chargedWeightGrams: c.chargedWeightGrams,
        destinationPin,
        originPin,
        cartonCount: cartons.length,
      })
      totalCharge += r.charge
      totalChargedWeight += c.chargedWeightGrams
      zone = r.zone
      cartonBreakdown.push({ weightGrams: c.chargedWeightGrams, charge: r.charge, zone: r.zone })
    }
  }

  // COD fee is computed separately — NOT folded into totalCharge so callers can show it as its own line.
  const codFee = isCod
    ? Math.round(
        Math.max(bv.codSurchargeFlat, (bv.codSurchargePct / 100) * (typeof subtotal === 'number' ? subtotal : 0)) * 100
      ) / 100
    : 0

  // Carton-derived, so a per-kg rate prices identically whether the carrier quote succeeded,
  // fell back, or was skipped entirely — unlike totalChargedWeight, which is carrier-reported.
  const packedChargedWeightGrams = cartons.reduce((s, c) => s + c.chargedWeightGrams, 0)

  const ruleResult = applyDeliveryRules({
    baseCharge: round2(totalCharge),
    subtotal: typeof subtotal === 'number' ? subtotal : 0,
    settings: deliverySettings,
    weightGrams: totalWeightGrams,
    chargedWeightGrams: packedChargedWeightGrams,
  })

  // Min/max clamp the FINAL buyer-facing charge, after per-kg surcharge and delivery-rule
  // discounts — otherwise a per-kg surcharge added post-cap pushes the charge past the cap.
  // A charge that rules drove to 0 (free threshold / disabled / full discount) stays free.
  let finalCharge = ruleResult.charge
  if (finalCharge > 0) {
    if (bv.shippingMinCharge > 0 && finalCharge < bv.shippingMinCharge) finalCharge = bv.shippingMinCharge
    if (bv.shippingMaxCharge > 0 && finalCharge > bv.shippingMaxCharge) finalCharge = bv.shippingMaxCharge
  }

  const result: RateBreakdown = {
    charge: round2(finalCharge),
    codFee,
    totalCharge: round2(finalCharge + codFee),
    zone,
    source: ruleResult.source === 'as_is' ? source : ruleResult.source,
    chargedWeightGrams: totalChargedWeight,
    cartonCount: cartons.length,
    cartons: cartonBreakdown,
    serviceable: true,
    serviceCod: service.cod,
    servicePrepaid: service.prepaid,
  }
  if (deliverySettings.freeThreshold > 0) result.freeShippingThreshold = deliverySettings.freeThreshold

  return result
}

/**
 * The cart's lines as shipment items (per-piece weight and dimensions, pack specs attached). Throws when none resolve.
 * asWeighed (abroad) keeps a set weight under 50 g as it is.
 */
export async function loadShipmentItems(cartItems: RateInput['cartItems'], bv: BusinessValues, opts: { asWeighed?: boolean } = {}): Promise<ShipmentItem[]> {
  const subVariantIds: string[] = (cartItems || []).filter(i => i.subVariantId).map(i => i.subVariantId as string)
  const variantIds: string[] = (cartItems || [])
    .filter(i => i.variantId && !i.subVariantId)
    .map(i => i.variantId as string)
  const productIds: string[] = (cartItems || [])
    .filter(i => !i.variantId && !i.subVariantId)
    .map(i => i.productId as string)

  const shipmentItems: ShipmentItem[] = []
  // Weight and dimensions are per piece; quantity is in selling units (a set of 10 = 10 pieces).
  const factors = await piecesPerUnit((cartItems || []).map(i => ({ productId: i.productId, variantId: i.variantId, subVariantId: i.subVariantId, unit: i.buyUnit })))
  const pieces = new Map((cartItems || []).map((it, k) => [it, (it.quantity || 1) * factors[k]]))

  if (subVariantIds.length > 0) {
    const subVariants = await queryMany(
      `SELECT sv.id, sv.sub_variant_name,
              COALESCE(sv.weight_grams, pv.weight_grams, p.weight_grams, 500) AS weight_grams,
              COALESCE(sv.package_type, pv.package_type, p.package_type) AS package_type,
              COALESCE(sv.length_cm, pv.length_cm, p.length_cm) AS length_cm,
              COALESCE(sv.breadth_cm, pv.breadth_cm, p.breadth_cm) AS breadth_cm,
              COALESCE(sv.height_cm, pv.height_cm, p.height_cm) AS height_cm
       FROM product_sub_variants sv
       JOIN product_variants pv ON pv.id = sv.variant_id
       JOIN products p ON p.id = sv.product_id
       WHERE sv.id = ANY($1::uuid[])`,
      [subVariantIds]
    )
    for (const item of cartItems.filter(i => i.subVariantId)) {
      const sv = (subVariants || []).find((r: any) => r.id === item.subVariantId)
      if (sv) {
        shipmentItems.push({
          packageType: sv.package_type || null,
          weightGrams: resolveShipWeight(sv.weight_grams, bv, opts.asWeighed),
          quantity: pieces.get(item) ?? (item.quantity || 1),
          storedDims: {
            length_cm: sv.length_cm ? parseFloat(sv.length_cm) : null,
            breadth_cm: sv.breadth_cm ? parseFloat(sv.breadth_cm) : null,
            height_cm: sv.height_cm ? parseFloat(sv.height_cm) : null,
          },
          variantName: sv.sub_variant_name,
        })
      }
    }
  }

  if (variantIds.length > 0) {
    const variants = await queryMany(
      `SELECT pv.id, pv.variant_name,
              COALESCE(pv.weight_grams, p.weight_grams, 500) AS weight_grams,
              COALESCE(pv.package_type, p.package_type) AS package_type,
              COALESCE(pv.length_cm, p.length_cm) AS length_cm,
              COALESCE(pv.breadth_cm, p.breadth_cm) AS breadth_cm,
              COALESCE(pv.height_cm, p.height_cm) AS height_cm
       FROM product_variants pv
       JOIN products p ON p.id = pv.product_id
       WHERE pv.id = ANY($1::uuid[])`,
      [variantIds]
    )
    for (const item of cartItems.filter(i => i.variantId && !i.subVariantId)) {
      const v = (variants || []).find((r: any) => r.id === item.variantId)
      if (v) {
        shipmentItems.push({
          packageType: v.package_type || null,
          weightGrams: resolveShipWeight(v.weight_grams, bv, opts.asWeighed),
          quantity: pieces.get(item) ?? (item.quantity || 1),
          storedDims: {
            length_cm: v.length_cm ? parseFloat(v.length_cm) : null,
            breadth_cm: v.breadth_cm ? parseFloat(v.breadth_cm) : null,
            height_cm: v.height_cm ? parseFloat(v.height_cm) : null,
          },
          variantName: v.variant_name,
        })
      }
    }
  }

  if (productIds.length > 0) {
    const products = await queryMany(
      `SELECT id, name, weight_grams, package_type, length_cm, breadth_cm, height_cm
       FROM products WHERE id = ANY($1::uuid[])`,
      [productIds]
    )
    for (const item of cartItems.filter(i => !i.variantId && !i.subVariantId)) {
      const p = (products || []).find((r: any) => r.id === item.productId)
      if (p) {
        shipmentItems.push({
          packageType: p.package_type || null,
          weightGrams: resolveShipWeight(p.weight_grams, bv, opts.asWeighed),
          quantity: pieces.get(item) ?? (item.quantity || 1),
          storedDims: {
            length_cm: p.length_cm ? parseFloat(p.length_cm) : null,
            breadth_cm: p.breadth_cm ? parseFloat(p.breadth_cm) : null,
            height_cm: p.height_cm ? parseFloat(p.height_cm) : null,
          },
          variantName: p.name,
        })
      }
    }
  }

  if (shipmentItems.length === 0) {
    throw new Error('No valid cart items')
  }
  await attachPackSpecs(shipmentItems)
  return shipmentItems
}
