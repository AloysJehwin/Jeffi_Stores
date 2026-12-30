import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import { getRedisClient } from '@/lib/shared/redis'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { piecesPerUnit } from '@/lib/catalog/unit-factor'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { enabledProviders, getProvider } from '@/lib/shipping/providers'
import { delhiveryExpectedDelivery } from '@/lib/shipping/providers/delhivery'
import { holdsLine } from '@/lib/warehouses/routing-pure'
import type { RoutingCandidate } from '@/lib/warehouses/types'
import { packIntoCartons, CARTON_MAX_WEIGHT_GRAMS } from '@/lib/shipping/shipping'
import { loadShipmentItems, type RateInput } from '@/lib/shipping/shipping-rate'
import {
  SAME_DAY_SETTINGS_KEY,
  parseSameDaySettings,
  sameDayPrice,
  sameDayWindow,
  istInstant,
  nextDeliveryDay,
  type FastSpeed,
  type SameDaySettings,
} from '@/lib/shipping/same-day-settings'
import { isFastSpeed } from '@/lib/shipping/delivery-speed'
import { orderOptionCharge } from '@/lib/shipping/option-delivery'
import { loadOptionDelivery } from '@/lib/shipping/option-delivery-load'

export { recordDeliverySpeed, isDeliverySpeed, isFastSpeed, type DeliverySpeed } from '@/lib/shipping/delivery-speed'

// Fast delivery from one warehouse, booked as Delhivery Express with NDD. Offered at checkout only when the store
// switched it on, it is before the cut-off on a working day, the lane qualifies, every line is in stock there and
// Delhivery quotes a rate. Next-day takes its date from Delhivery's TAT API (mot N) and is offered only when that
// date is the next delivery day; same-day rests on the store's own Delhivery contract for its listed lanes.
// The store's own Delhivery account answers every call (resolveDelhiveryToken).

export type SameDayReason =
  | 'disabled'
  | 'not_connected'
  | 'no_warehouse'
  | 'closed_today'
  | 'after_cutoff'
  | 'cod_not_allowed'
  | 'not_serviceable'
  | 'out_of_stock'
  | 'too_heavy'
  | 'no_rate'
  | 'nothing_to_ship'
  | 'ships_later'

export type SameDayQuote =
  | {
      available: true
      speed: FastSpeed
      charge: number
      /** Delhivery's Express rate before the store's markup. */
      carrierRate: number
      promiseAt: string
      cutoffAt: string
      warehouseId: string
      pickupLocation: string | null
    }
  | { available: false; reason: SameDayReason }

const no = (reason: SameDayReason): SameDayQuote => ({ available: false, reason })

let cache: { value: SameDaySettings; expiresAt: number } | null = null

export async function loadSameDaySettings(): Promise<SameDaySettings> {
  if (cache && Date.now() < cache.expiresAt) return cache.value
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [SAME_DAY_SETTINGS_KEY]).catch(() => null)
  const value = parseSameDaySettings(row?.value ?? null)
  cache = { value, expiresAt: Date.now() + 30_000 }
  return value
}

export function invalidateSameDaySettings() {
  cache = null
}

export async function saveSameDaySettings(s: SameDaySettings): Promise<void> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [SAME_DAY_SETTINGS_KEY, JSON.stringify(s)]
  )
  invalidateSameDaySettings()
}

interface SameDayWarehouse {
  id: string
  pincode: string | null
  working_days: number[] | null
  is_default: boolean
  pickup_location: string | null
}

/** The configured warehouse, else the default one; active only. */
export async function sameDayWarehouse(warehouseId: string | null): Promise<SameDayWarehouse | null> {
  return queryOne<SameDayWarehouse>(
    `SELECT w.id, w.pincode, w.working_days, w.is_default,
            (SELECT COALESCE(l.remote_name, l.remote_id) FROM warehouse_provider_locations l
              WHERE l.warehouse_id = w.id AND l.provider = 'delhivery' AND l.status = 'synced' LIMIT 1) AS pickup_location
       FROM warehouses w
      WHERE w.is_active AND ($1::uuid IS NULL AND w.is_default OR w.id = $1::uuid)
      ORDER BY w.is_default DESC LIMIT 1`,
    [warehouseId]
  ).catch(() => null)
}

/** Delhivery's district for a pincode, cached a day: the same-city test when the store lists no pincodes. */
async function districtOf(pin: string, tenantId: string | undefined): Promise<string | null> {
  const key = `sameday:district:${tenantId ?? ''}:${pin}`
  const redis = getRedisClient()
  const hit = await redis.get(key).catch(() => null)
  if (hit) return hit
  const r = await getProvider('delhivery').serviceability(pin, { originPin: pin, cod: false, weightKg: 0.5 }, tenantId)
  const district = r.serviceable && r.district ? r.district.trim().toLowerCase() : null
  if (district) await redis.set(key, district, 'EX', 24 * 3600).catch(() => {})
  return district
}

/** Every physical line is held at the warehouse with enough stock. A product assigned to no warehouse counts as
 *  held by the default one (stock is then checked store-wide when the order is placed). */
export async function linesInStockAt(warehouse: Pick<SameDayWarehouse, 'id' | 'is_default'>, cartItems: RateInput['cartItems']): Promise<boolean> {
  const lines = cartItems.filter(i => i.productId)
  if (!lines.length) return false
  const productIds = [...new Set(lines.map(i => i.productId as string))]
  const holds = await queryMany<{ warehouse_id: string; product_id: string; variant_id: string | null; sub_variant_id: string | null; stock_quantity: number | null }>(
    `SELECT pw.warehouse_id, pw.product_id, pw.variant_id, pw.sub_variant_id, pw.stock_quantity::float8 AS stock_quantity
       FROM product_warehouses pw JOIN warehouses w ON w.id = pw.warehouse_id
      WHERE w.is_active AND pw.product_id = ANY($1::uuid[])`,
    [productIds]
  )
  const factors = await piecesPerUnit(lines.map(i => ({ productId: i.productId, variantId: i.variantId, subVariantId: i.subVariantId, unit: i.buyUnit })))
  const candidate: RoutingCandidate = {
    id: warehouse.id,
    isDefault: warehouse.is_default,
    pincode: null,
    holds: holds
      .filter(h => h.warehouse_id === warehouse.id)
      .map(h => ({ productId: h.product_id, variantId: h.variant_id, subVariantId: h.sub_variant_id, stock: h.stock_quantity })),
  }
  return lines.every((l, k) => {
    const assigned = holds.some(h => h.product_id === l.productId)
    if (!assigned) return warehouse.is_default
    const line = { orderItemId: '', productId: l.productId as string, variantId: l.variantId ?? null, subVariantId: l.subVariantId ?? null, quantity: 0 }
    const { held, stock } = holdsLine(candidate, line)
    const pieces = (Number(l.quantity) || 1) * (factors[k] || 1)
    return held && (stock == null || stock >= pieces)
  })
}

/** Whether same-day can be offered for this cart and pincode right now, and at what price. Never throws. */
export async function quoteSameDay(input: { destinationPin: string; cartItems: RateInput['cartItems']; isCod?: boolean; now?: Date }): Promise<SameDayQuote> {
  try {
    const settings = await loadSameDaySettings()
    if (!settings.enabled) return no('disabled')
    if (input.isCod && !settings.allowCod) return no('cod_not_allowed')
    const tenantId = (await billingTenantId().catch(() => null)) ?? undefined
    const enabled = await enabledProviders(tenantId).catch(() => [])
    if (!enabled.some(p => p.id === 'delhivery')) return no('not_connected')

    const warehouse = await sameDayWarehouse(settings.warehouseId)
    if (!warehouse?.pincode || !/^\d{6}$/.test(warehouse.pincode)) return no('no_warehouse')
    const window = sameDayWindow(input.now ?? new Date(), settings, warehouse.working_days)
    if (!window.open) return no(window.reason)

    const physical = await physicalLines(input.cartItems)
    if (!physical.length) return no('nothing_to_ship')
    // An option that ships later can't arrive fast; an option's extra charge is added as on standard delivery.
    const options = await loadOptionDelivery(physical)
    if (options.some(o => o.extraDays > 0)) return no('ships_later')
    const optionCharge = orderOptionCharge(physical.map((l, k) => ({ variantId: l.variantId, subVariantId: l.subVariantId, option: options[k] })))

    const pin = String(input.destinationPin ?? '')
    if (!/^\d{6}$/.test(pin)) return no('not_serviceable')
    if (settings.pincodes.length && !settings.pincodes.includes(pin)) return no('not_serviceable')
    if (!(await linesInStockAt(warehouse, physical))) return no('out_of_stock')
    const items = await loadShipmentItems(physical, await getBusinessValues())
    const weightKg = items.reduce((n, i) => n + i.weightGrams * i.quantity, 0) / 1000
    if (weightKg > settings.maxWeightKg) return no('too_heavy')

    const delhivery = getProvider('delhivery')
    const service = await delhivery.serviceability(pin, { originPin: warehouse.pincode, cod: !!input.isCod, weightKg: 0.5 }, tenantId)
    if (!service.serviceable || (input.isCod ? !service.cod : !service.prepaid)) return no('not_serviceable')

    let promiseAt = window.promiseAt
    if (settings.speed === 'next_day') {
      const day = await nextDayDate(warehouse.pincode, pin, window.date, settings.cutoff, tenantId)
      if (!day) return no('not_serviceable')
      promiseAt = istInstant(day, settings.deliverBy)
    } else if (!settings.pincodes.length) {
      const [from, to] = await Promise.all([districtOf(warehouse.pincode, tenantId), service.district ? service.district.trim().toLowerCase() : districtOf(pin, tenantId)])
      if (!from || from !== to) return no('not_serviceable')
    }

    let rate = 0
    for (const c of packIntoCartons(items, CARTON_MAX_WEIGHT_GRAMS)) {
      rate += await expressRate(
        {
          destinationPin: pin,
          originPin: warehouse.pincode,
          cod: !!input.isCod,
          chargedWeightGrams: c.chargedWeightGrams,
          actualWeightGrams: c.actualWeightGrams,
          lengthCm: c.length_cm,
          breadthCm: c.breadth_cm,
          heightCm: c.height_cm,
          mode: 'express',
        },
        tenantId
      )
    }
    if (!(rate > 0)) return no('no_rate')

    return {
      available: true,
      speed: settings.speed,
      charge: Math.round((sameDayPrice(rate, settings) + optionCharge) * 100) / 100,
      carrierRate: Math.round(rate * 100) / 100,
      promiseAt: promiseAt.toISOString(),
      cutoffAt: window.cutoffAt.toISOString(),
      warehouseId: warehouse.id,
      pickupLocation: warehouse.pickup_location,
    }
  } catch {
    return no('no_rate')
  }
}

/** Delhivery's Express rate for one carton, cached six hours per lane and weight: the rate API allows 50 calls
 *  per five minutes per IP, shared by every store. */
async function expressRate(input: Parameters<ReturnType<typeof getProvider>['quoteRate']>[0], tenantId: string | undefined): Promise<number> {
  const key = `sameday:rate:${tenantId ?? ''}:${input.originPin}:${input.destinationPin}:${input.cod ? 'cod' : 'pp'}:${input.chargedWeightGrams}`
  const redis = getRedisClient()
  const hit = await redis.get(key).catch(() => null)
  if (hit != null && Number(hit) > 0) return Number(hit)
  const r = await getProvider('delhivery').quoteRate(input, tenantId)
  if (r.charge > 0) await redis.set(key, String(r.charge), 'EX', 6 * 3600).catch(() => {})
  return r.charge
}

/** The delivery day Delhivery gives an NDD parcel handed over at today's cut-off, when it is the next delivery
 *  day; null when the lane or the account has no NDD. Cached per lane and day: the TAT API's limit is per IP. */
async function nextDayDate(originPin: string, destPin: string, today: string, cutoff: string, tenantId: string | undefined): Promise<string | null> {
  const key = `sameday:ndd:${tenantId ?? ''}:${originPin}:${destPin}:${today}`
  const redis = getRedisClient()
  const hit = await redis.get(key).catch(() => null)
  if (hit) return hit === '-' ? null : hit
  const r = await delhiveryExpectedDelivery({ originPin, destPin, mot: 'N', pickupAt: `${today} ${cutoff}` }, tenantId)
  const next = nextDeliveryDay(today)
  const day = !r ? null : r.date ? (r.date >= today && r.date <= next ? r.date : null) : r.tat === 1 ? next : null
  if (r) await redis.set(key, day ?? '-', 'EX', 6 * 3600).catch(() => {})
  return day
}

/** Drops digital lines: they never ship. */
async function physicalLines(items: RateInput['cartItems']): Promise<RateInput['cartItems']> {
  const ids = [...new Set((items || []).map(i => i.productId).filter((id): id is string => !!id))]
  if (!ids.length) return []
  const digital = await queryMany<{ id: string }>(`SELECT id::text AS id FROM products WHERE id = ANY($1::uuid[]) AND is_digital = TRUE`, [ids])
  const skip = new Set(digital.map(r => r.id))
  return items.filter(i => i.productId && !skip.has(i.productId))
}

/** For an order route: null when standard was chosen, else the live quote, which must still be for the speed the
 *  customer picked (unavailable: refuse the order). */
export async function sameDayForOrder(
  speed: unknown,
  destinationPin: string,
  cartItems: RateInput['cartItems'],
  isCod: boolean
): Promise<SameDayQuote | null> {
  if (!isFastSpeed(speed) || !/^\d{6}$/.test(destinationPin)) return null
  const quote = await quoteSameDay({ destinationPin, cartItems, isCod })
  return quote.available && quote.speed !== speed ? no('disabled') : quote
}
