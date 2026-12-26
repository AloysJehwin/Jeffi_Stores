import 'server-only'
import { orderAddressSql } from '@jeffi/gst'
import { queryMany, queryOne } from '@/lib/shared/db'
import { zoneServiceability } from '@/lib/shipping/zone-check'
import { addressCountryCode } from '@/lib/shared/address-formats'
import { logActivity } from '@/lib/shared/activity'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { zoneCharge, zoneFor, type ZoneCharge } from '@/lib/shipping/zones'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import { addressChangeBlockReason, snapshotAddress, sameAddress, ADDRESS_SNAPSHOT_COLUMNS, type AddressSnapshot } from './address-change'

// A customer's request to deliver a confirmed order to another saved address (storefront route and
// the support assistant). The caller has already checked the customer may open the order.

export type AddressChangeSubmit =
  | { ok: true; request: { id: string; status: 'pending'; newAddress: AddressSnapshot; adminNotes: null; createdAt: string } }
  | { ok: false; status: number; error: string; unserviceable?: boolean }

export const ORDER_ADDRESS_SELECT = `
  SELECT o.id, o.order_number, o.user_id, o.status, o.awb_number, o.irn, o.irn_status, o.eway_bill_no,
         o.payment_mode, o.payment_status, o.shipping_address_id, o.customer_name,
         ${orderAddressSql('o')} AS current_address
    FROM orders o`

// Abroad, the order's parcel as checkout weighed it, for the new zone's weight bands; null when it can't be told. The
// rate module loads the carriers, so it is imported only here.
async function orderParcelGrams(orderId: string): Promise<number | null> {
  try {
    const lines = await queryMany<{ product_id: string; variant_id: string | null; sub_variant_id: string | null; quantity: string | number; buy_unit: string | null }>(
      `SELECT product_id, variant_id, sub_variant_id, quantity, buy_unit FROM order_items WHERE order_id = $1 AND is_digital IS NOT TRUE`,
      [orderId]
    )
    if (!lines?.length) return null
    const [{ zoneParcelGrams }, { getBusinessValues }] = await Promise.all([import('@/lib/shipping/shipping-rate'), import('@/lib/catalog/site-controls')])
    return await zoneParcelGrams(
      lines.map(l => ({ productId: l.product_id, variantId: l.variant_id, subVariantId: l.sub_variant_id, quantity: Number(l.quantity), buyUnit: l.buy_unit })),
      await getBusinessValues()
    )
  } catch {
    return null
  }
}

/** Outside India: what the zone that takes the address would charge for the order's parcel, in the store's currency,
 *  for staff to set beside what the order paid (the order keeps that price). Null in India, or when no zone takes the
 *  address or a parcel this heavy. */
export async function addressZoneCharge(orderId: string, address: unknown, subtotal: number): Promise<ZoneCharge | null> {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  if (region.isIndia) return null
  const postcode = String((address as { postal_code?: unknown } | null)?.postal_code ?? '')
  const found = zoneFor(await loadShippingZones(), addressCountryCode(address, region.country), postcode)
  if (!found.zone) return null
  const grams = await orderParcelGrams(orderId)
  return zoneCharge(found.zone, { weightGrams: grams ?? 0, subtotal, currency: region.currency })
}

export async function submitAddressChange(order: any, addressId: string, userId: string): Promise<AddressChangeSubmit> {
  const blocked = addressChangeBlockReason(order)
  if (blocked) return { ok: false, status: 400, error: blocked }

  const address = await queryOne<any>(`SELECT id, ${ADDRESS_SNAPSHOT_COLUMNS} FROM addresses WHERE id = $1 AND user_id = $2`, [addressId, userId])
  if (!address) return { ok: false, status: 404, error: 'Address not found' }

  const newAddress = snapshotAddress(address)
  if (sameAddress(newAddress, order.current_address)) {
    return { ok: false, status: 400, error: 'This is already the delivery address for this order.' }
  }

  // Same gate checkout applies, so an address change cannot route around it. Outside India the store's zones answer,
  // for a new country as well as a new postcode, and the new zone must take the order's weight; in India the store's
  // carrier answers for a new pincode, and without one the staff who approve the change decide. The price stays as it is.
  const pinChanged = String(newAddress.postal_code) !== String(order.current_address?.postal_code ?? '')
  const zoned =
    pinChanged || String(newAddress.country ?? '') !== String(order.current_address?.country ?? '')
      ? await zoneServiceability(String(newAddress.postal_code ?? ''), addressCountryCode(address, '') || null, () => orderParcelGrams(order.id))
      : null
  if (zoned && !zoned.serviceable) {
    return { ok: false, status: 422, error: 'Delivery is not available to this address.', unserviceable: true }
  }
  if (!zoned && pinChanged) {
    const isCod = order.payment_mode === 'cod' || String(order.payment_status || '').startsWith('cod')
    // Loads the carriers, so only here.
    const { checkoutServiceability } = await import('@/lib/shipping/serviceability')
    const service = await checkoutServiceability(String(newAddress.postal_code ?? ''), { cod: isCod })
    if (!service.serviceable && !service.unconfigured) {
      return { ok: false, status: 422, error: service.error || 'Delivery is not available to this pincode.', unserviceable: true }
    }
    if (service.serviceable && isCod && !service.cod) return { ok: false, status: 422, error: 'Cash on delivery is not available to this pincode.' }
  }

  let created: { id: string; created_at: string } | null
  try {
    created = await queryOne<{ id: string; created_at: string }>(
      `INSERT INTO address_change_requests
         (order_id, requested_by_user_id, old_address_id, new_address_id, old_address_snapshot, new_address_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, created_at`,
      [
        order.id,
        userId,
        order.shipping_address_id ?? null,
        address.id,
        order.current_address ? JSON.stringify(snapshotAddress(order.current_address)) : null,
        JSON.stringify(newAddress),
      ]
    )
  } catch (err: any) {
    if (err?.code === '23505') return { ok: false, status: 409, error: 'An address change request is already pending for this order.' }
    throw err
  }

  logActivity({
    userId,
    kind: 'address_change',
    referenceId: order.id,
    referenceType: 'orders',
    summary: `Delivery address change requested for #${order.order_number}`,
    metadata: { requestId: created?.id, postalCode: newAddress.postal_code },
  }).catch(() => {})

  createAdminNotification({
    type: 'address_change_requested',
    category: 'orders',
    title: `Address change — #${order.order_number}`,
    message: `${order.customer_name || 'Customer'} asked to deliver to ${newAddress.city}, ${newAddress.state} ${newAddress.postal_code}`,
    link: `/admin/orders/${order.id}`,
    entityType: 'address_change',
    entityId: String(created?.id),
    severity: 'warning',
    scope: 'orders:read',
  }).catch(() => {})

  return { ok: true, request: { id: String(created?.id), status: 'pending', newAddress, adminNotes: null, createdAt: String(created?.created_at) } }
}
