import 'server-only'
import { orderAddressJoinSql } from '@jeffi/gst'
import { queryOne, query, queryMany } from '@/lib/shared/db'
import { round2 } from '@/lib/catalog/gst'
import { computeShipmentDims, fallbackShippingRate, ShipmentItem } from '@/lib/shipping/shipping'
import { notifyOrderShipped } from '@/lib/shared/notify'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { courierConsignee } from '@/lib/shipping/delhivery'
import { carrierForBooking, type ProviderId, type ProviderPackage, type PickupLocationInfo } from '@/lib/shipping/providers'
import { aggregatePackages } from '@/lib/shipping/providers/packages'
import { checkWalletForShipment, chargeDeliveryEstimate } from '@/lib/payments/wallet'
import { resolveShippingAccount } from '@/lib/shipping/delhivery-account'
import { applyCourierEdd } from '@/lib/shipping/courier-edd'
import { orderItemFactorSql } from '@/lib/orders/unit-conversion'
import { soldUnitPriceSql } from '@/lib/orders/unit-price'
import { marketplaceRefusal } from '@/lib/marketplace/order-guard'
import { completeAutoTask } from '@/lib/shared/auto-tasks'
import { attachPackSpecs } from '@/lib/packing/boxes'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import type { Warehouse } from '@/lib/warehouses/types'

export type CreateShipmentResult =
  | { ok: true; status?: number; body: Record<string, unknown> }
  | { ok: false; status: number; body: Record<string, unknown> }

export async function createOrderShipment(
  orderId: string,
  opts: { pickupLocation?: string | null; provider?: ProviderId | null; packages?: ProviderPackage[] | null } = {}
): Promise<CreateShipmentResult> {
  const id = orderId
  const bv = await getBusinessValues()
  const ORIGIN_PIN = bv.delhiveryOriginPincode
  const PICKUP_LOCATION = bv.pickupLocation
  const SELLER_NAME = bv.sellerName
  const SELLER_ADD = bv.sellerAddress
  const SELLER_PHONE = bv.sellerPhone
  const { storeOrigin } = await import('@/lib/catalog/brand')
  const RETURN_ORIGIN = await storeOrigin()

  const order = await queryOne<any>(
    `
    SELECT
      o.*,
      sa.full_name, sa.address_line1, sa.address_line2, sa.landmark,
      sa.city, sa.state, sa.postal_code, sa.phone AS consignee_phone,
      u.email AS user_email,
      (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id AND oi.is_digital IS NOT TRUE)::int
        AS physical_item_count
    FROM orders o
    ${orderAddressJoinSql('sa', 'o')}
    LEFT JOIN users u ON u.id = o.user_id
    WHERE o.id = $1
  `,
    [id]
  )

  if (!order) return { ok: false, status: 404, body: { error: 'Order not found' } }
  const marketplace = marketplaceRefusal(order.source, 'delhivery')
  if (marketplace) return { ok: false, status: 409, body: { error: marketplace } }
  if (order.awb_number)
    return { ok: false, status: 409, body: { error: 'Shipment already created', awb: order.awb_number } }
  if (order.physical_item_count === 0)
    return { ok: false, status: 422, body: { error: 'This order has only digital items — nothing to ship.' } }

  // Platform-account tenants (Jeffi Stores included) pay from the prepaid wallet; own-account tenants don't.
  const tenantId = await billingTenantId()
  // A same-day or next-day order books Delhivery Express (NDD) unless staff pick another carrier for it.
  const fast = (order.delivery_speed === 'same_day' || order.delivery_speed === 'next_day') && (!opts.provider || opts.provider === 'delhivery')
  const booking = await carrierForBooking(tenantId, {
    cod: order.payment_mode === 'cod' && order.payment_status !== 'cod_collected',
    requested: opts.provider ?? (fast ? 'delhivery' : null),
  })
  if (!booking.ok) return { ok: false, status: 409, body: { error: booking.error } }
  const provider = booking.provider
  const account = await resolveShippingAccount(tenantId, provider.id)
  if (!account.ok) return { ok: false, status: 409, body: { error: account.error } }

  // Pickup warehouse: honour the posted choice only if it belongs to this account's
  // warehouses (cross-validated against the carrier's list); otherwise fall back to the
  // tenant's stored default so a bad/foreign name can never reach the carrier.
  const owned = await provider.pickupLocations.list(tenantId).catch(() => [])
  let pickupLocationName = provider.id === 'shiprocket' ? await shiprocketPickupDefault(PICKUP_LOCATION, owned) : PICKUP_LOCATION
  const requested = String(opts.pickupLocation || '').trim()
  if (requested && owned.some(w => w.name === requested)) pickupLocationName = requested
  const originPin = String((provider.id === 'delhivery' ? '' : owned.find(w => w.name === pickupLocationName)?.pin) || ORIGIN_PIN || '')

  const region = await getStoreRegion().catch(() => INDIA_REGION)
  const pin = order.postal_code
  // Six-digit PINs are India's; abroad the address met its own country's format when it was saved.
  if (region.isIndia && (!pin || !/^\d{6}$/.test(pin))) {
    return { ok: false, status: 422, body: { error: 'Order has invalid or missing delivery pincode' } }
  }

  const consignee = courierConsignee({
    name: order.full_name || order.customer_name,
    phones: [order.consignee_phone, order.customer_phone],
    addressParts: [order.address_line1, order.address_line2, order.landmark],
    city: order.city,
    state: order.state,
  })
  if (!consignee.ok) return { ok: false, status: 422, body: { error: consignee.error } }
  const { name: consigneeName, phone: consigneePhone, address } = consignee

  const totalAmount = String(round2(Number(order.total_amount)))
  // COD orders must be shipped as COD with the collectable amount so Delhivery
  // collects cash on delivery; everything else ships Prepaid. Guard against a COD
  // order that was already paid (cod_collected) — then it's effectively prepaid.
  const isCodShipment = order.payment_mode === 'cod' && order.payment_status !== 'cod_collected'
  const codAmount = isCodShipment ? totalAmount : '0'
  const orderDate = new Date(order.created_at).toISOString().slice(0, 10)
  const baseRef = order.order_number || order.id.slice(0, 12)
  const invoiceRef = `${baseRef}-${Date.now()}`

  const orderItemRows = await queryMany<any>(
    `
    SELECT
      COALESCE(oi.base_quantity, oi.quantity * COALESCE(${orderItemFactorSql()}, 1)) AS pieces,
      oi.variant_id,
      oi.product_name, oi.quantity AS line_qty, ${soldUnitPriceSql()} AS unit_price,
      COALESCE(pv.variant_name, '') AS variant_name,
      COALESCE(oi.weight_grams, sv.weight_grams, pv.weight_grams, p.weight_grams, 500) AS weight_grams,
      COALESCE(oi.package_type, sv.package_type, pv.package_type, p.package_type) AS package_type,
      COALESCE(oi.length_cm, sv.length_cm, pv.length_cm, p.length_cm) AS length_cm,
      COALESCE(oi.breadth_cm, sv.breadth_cm, pv.breadth_cm, p.breadth_cm) AS breadth_cm,
      COALESCE(oi.height_cm, sv.height_cm, pv.height_cm, p.height_cm) AS height_cm
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    LEFT JOIN product_variants pv ON pv.id = oi.variant_id
    LEFT JOIN product_sub_variants sv ON sv.id = oi.sub_variant_id
    WHERE oi.order_id = $1 AND oi.is_digital IS NOT TRUE
  `,
    [id]
  )

  // What the parcel holds: abroad its own products, which a customs declaration names; India keeps its text.
  const productDesc = region.isIndia ? 'Hardware / Fasteners' : contentsOf(orderItemRows || [])
  // Abroad the parcel leaves from the store's default warehouse: the delhivery_* settings and their fallbacks are India's.
  const home = region.isIndia ? null : await shipFrom()

  const shipmentItems: ShipmentItem[] = (orderItemRows || []).map((row: any) => ({
    packageType: row.package_type || null,
    weightGrams: parseFloat(row.weight_grams) || 500,
    // Weight/dimensions are per piece; ship every piece of a set.
    quantity: Number(row.pieces) || 1,
    storedDims: {
      length_cm: row.length_cm ? parseFloat(row.length_cm) : null,
      breadth_cm: row.breadth_cm ? parseFloat(row.breadth_cm) : null,
      height_cm: row.height_cm ? parseFloat(row.height_cm) : null,
    },
    variantName: row.variant_name || undefined,
  }))
  await attachPackSpecs(shipmentItems)

  const dims = computeShipmentDims(
    shipmentItems.length > 0
      ? shipmentItems
      : [
          {
            packageType: 'flat_poly_auto',
            weightGrams: 500,
            quantity: 1,
            storedDims: { length_cm: null, breadth_cm: null, height_cm: null },
          },
        ]
  )

  const packages: ProviderPackage[] = opts.packages?.length
    ? opts.packages
    : [{ weightGrams: dims.chargedWeightGrams, lengthCm: dims.length_cm, breadthCm: dims.breadth_cm, heightCm: dims.height_cm }]
  const parcel = aggregatePackages(packages)
  const weightKg = parcel.weightKg
  const chargedWeightGrams = opts.packages?.length ? Math.round(weightKg * 1000) : dims.chargedWeightGrams

  // Wallet hold = the quoted shipping, or a rate-card estimate when the customer shipped free.
  // Checked BEFORE the AWB is minted so an unpaid shipment is never created.
  let estimateInr = 0
  if (account.mode === 'platform') {
    estimateInr =
      Number(order.shipping_amount) > 0
        ? Number(order.shipping_amount)
        : fallbackShippingRate({
            chargedWeightGrams,
            destinationPin: pin,
            originPin: String(originPin || pin),
            cartonCount: 1,
          }).charge
    const check = await checkWalletForShipment({ tenantId, estimateInr, carrier: provider.id })
    if (!check.ok) {
      return { ok: false, status: 402, body: { error: check.error, neededInr: check.neededInr, balanceInr: check.balanceInr, floorInr: check.floorInr } }
    }
  }

  // Booked straight from confirmed: the goods leave the stock and the invoice gets its number before the courier is asked.
  // On processing without them taken, they leave first.
  const stop = await (await import('@/lib/orders/placement')).readyToShip(id, order.status)
  if (stop) return { ok: false, status: 409, body: { error: await (await import('@/lib/i18n/api-text')).adminApi(`startProcessing.${stop.why}`, stop.values) } }

  const created = await provider.createShipment({
    tenantId,
    orderRef: order.order_number,
    invoiceRef,
    orderDate,
    consignee: { name: consigneeName, phone: consigneePhone, address, city: consignee.city, state: consignee.state, pin, email: order.user_email || order.customer_email || undefined },
    payment: { mode: isCodShipment ? 'cod' : 'prepaid', codAmount: Number(codAmount), totalAmount: Number(totalAmount) },
    packages,
    pickupLocation: pickupLocationName,
    origin: home
      ? { pin: home.pincode ?? '', address: [home.address, home.address_line2].filter(Boolean).join(', '), phone: home.phone ?? '', sellerName: home.name, city: home.city ?? '', state: home.state ?? '' }
      : { pin: String(ORIGIN_PIN || ''), address: SELLER_ADD, phone: SELLER_PHONE, sellerName: SELLER_NAME, city: RETURN_ORIGIN.city, state: RETURN_ORIGIN.state },
    items: (orderItemRows || []).map((r: any) => ({
      name: [r.product_name, r.variant_name].filter(Boolean).join(' - ') || productDesc,
      units: Number(r.line_qty) || 1,
      price: Number(r.unit_price) || 0,
    })),
    productDesc,
    ewayBill: order.eway_bill_no || null,
    speed: fast ? (order.delivery_speed as 'same_day' | 'next_day') : 'standard',
  })
  if (!created.ok) {
    return { ok: false, status: created.status, body: { error: created.error, ...(created.code ? { code: created.code } : {}), ...(created.details ? { details: created.details } : {}) } }
  }
  const { awb, estimatedDeliveryDate } = created

  // Single deduction point for a forward shipment, keyed to the AWB (idempotent). If a concurrent
  // charge drained the wallet since the pre-check, cancel the AWB rather than ship unpaid.
  if (account.mode === 'platform') {
    const charge = await chargeDeliveryEstimate({
      tenantId,
      carrier: provider.id,
      kind: 'forward',
      items: [{ awb, orderRef: order.order_number, estimateInr }],
    })
    if (!charge.ok) {
      const cancelled = await provider
        .cancelShipment({ awb, providerOrderId: created.providerOrderId, providerShipmentId: created.providerShipmentId }, tenantId)
        .then(r => r.ok)
        .catch(() => false)
      return { ok: false, status: 402, body: {
          error: cancelled
            ? charge.error
            : `${charge.error} AWB ${awb} was created but could not be cancelled automatically — cancel it in ${provider.label}.`,
        } }
    }
  }

  await query(
    `UPDATE orders SET awb_number = $1, status = 'processing',
      shipment_status = COALESCE(shipment_status, 'created'),
      delhivery_quoted_weight_kg = $3,
      shipping_provider = $4, provider_order_id = $5, provider_shipment_id = $6, courier_name = $7, package_count = $8,
      updated_at = NOW()
     WHERE id = $2`,
    [awb, id, weightKg, provider.id, created.providerOrderId ?? null, created.providerShipmentId ?? null, created.courierName ?? provider.label, packages.length]
  )
  await applyCourierEdd(id, estimatedDeliveryDate ?? null, 'created').catch(() => {})
  // An earlier automatic attempt may have left "Create the shipment" open (lib/orders/placement.ts).
  await completeAutoTask('create_shipment', id).catch(() => {})

  // The customer's own channel (SMS, or WhatsApp with SMS as its fallback) plus the app inbox.
  notifyOrderShipped(order.user_id ?? null, order.order_number, created.courierName || provider.label, awb).catch(() => {})

  return { ok: true, body: {
    awb,
    provider: provider.id,
    courierName: created.courierName ?? provider.label,
    sortCode: created.sortCode ?? undefined,
    estimatedDeliveryDate,
    message: `Shipment created. AWB: ${awb}`,
    walletChargedInr: account.mode === 'platform' ? estimateInr : undefined,
  } }
}

/** The order's product names, each once, as one line of at most 100 characters. */
export function contentsOf(rows: Array<{ product_name?: string | null }>): string {
  const names = Array.from(new Set(rows.map(r => String(r.product_name ?? '').trim()).filter(Boolean)))
  return (names.join(', ') || 'Goods').slice(0, 100)
}

type ShipFrom = Pick<Warehouse, 'name' | 'address' | 'address_line2' | 'phone' | 'city' | 'state' | 'pincode'>

async function shipFrom(): Promise<ShipFrom | null> {
  return queryOne<ShipFrom>(
    `SELECT name, address, address_line2, phone, city, state, pincode FROM warehouses WHERE is_default AND is_active LIMIT 1`,
    []
  ).catch(() => null)
}

// Shiprocket names pickup locations by a nickname set in its panel: the store's saved one, else the
// shared warehouse name when Shiprocket knows it, else its first location.
async function shiprocketPickupDefault(sharedName: string, owned: PickupLocationInfo[]): Promise<string> {
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = 'shiprocket_pickup_location'`, []).catch(() => null)
  const saved = row?.value
  if (saved && (!owned.length || owned.some(o => o.name === saved))) return saved
  if (owned.some(o => o.name === sharedName)) return sharedName
  return owned[0]?.name || sharedName
}
