import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { getBusinessValues, getFeatureFlags, type DefaultOrderStatus } from '@/lib/catalog/site-controls'
import { checkLineStock, deductOrderStock, InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { assignInvoiceNumber } from '@/lib/documents/invoice'
import { awaitsPayment } from '@/lib/orders/awaits-payment'
import { completeAutoTask, createAutoTask } from '@/lib/shared/auto-tasks'
import { hasPendingAddressChange } from '@/lib/orders/address-change'
import { ORDER_CHANNELS } from '@/lib/marketplace/types'

// Where a placed online order starts (Site Controls › Orders › "Status of a new order") and what follows:
//   pending    paid and COD orders wait for an admin to confirm them; nothing else happens.
//   confirmed  today's behaviour: an admin moves the order to processing, which checks and deducts stock.
//   processing the order moves on by itself once it is confirmed. With stock validation on, its stock is
//              checked and deducted then (as the admin's move would), and every product's storefront
//              availability follows its stock while checkout refuses more than is on hand, so a placed order
//              can't come up short. Still short (two buyers at once): it stays confirmed and the admin gets a task.
//              An order to be paid in advance goes on once its payment is approved, not before.
//              With stock validation off nothing is checked or deducted, as on the admin's move.
// "Create the shipment automatically" registers the AWB whenever an order reaches processing, either way.

/** Site Controls' default (cached briefly by getSiteControls); unreadable settings keep today's 'confirmed'. */
export async function defaultOrderStatus(): Promise<DefaultOrderStatus> {
  try {
    return (await getBusinessValues()).defaultOrderStatus ?? 'confirmed'
  } catch {
    return 'confirmed'
  }
}

/** The status a paid or COD order is written as at placement: pending stays pending, the rest confirm first. */
export async function placedOrderStatus(): Promise<'pending' | 'confirmed'> {
  return (await defaultOrderStatus()) === 'pending' ? 'pending' : 'confirmed'
}

/** Orders go straight to processing with stock checks: the storefront must then show and enforce real stock. */
export async function stockFollowsInventory(): Promise<boolean> {
  try {
    const [status, flags] = await Promise.all([defaultOrderStatus(), getFeatureFlags()])
    return status === 'processing' && !!flags.inventoryValidationEnabled
  } catch {
    return false
  }
}

export interface CheckoutLine {
  product_id: string | null
  variant_id?: string | null
  sub_variant_id?: string | null
  quantity: number | string
  buy_unit?: string | null
  product_name?: string | null
  variant_name?: string | null
  is_digital?: boolean | null
}

/** A customer-facing reason checkout can't go ahead, or null. Only enforced when stockFollowsInventory(). */
export async function checkoutStockError(lines: CheckoutLine[]): Promise<string | null> {
  const physical = lines.filter(l => l.product_id && !l.is_digital)
  if (!physical.length || !(await stockFollowsInventory())) return null
  const short = await checkLineStock({ query: (sql: string, params?: unknown[]) => query(sql, params as any[]) }, physical).catch(() => [])
  if (!short.length) return null
  const s = short[0]
  const left = Math.max(0, Math.floor(s.available_base / (s.factor || 1)))
  const unit = s.unit && s.factor > 1 ? ` ${s.unit}` : ''
  return left > 0
    ? `Only ${left}${unit} of ${s.label} ${left === 1 ? 'is' : 'are'} left. Lower the quantity to continue.`
    : `${s.label} has just sold out. Remove it to continue.`
}

/**
 * After a placed order is confirmed (its transaction committed): move it to processing when that is the default,
 * then create the shipment when that is switched on. Safe to call more than once and never throws; a failure
 * leaves the order where it is with a task for the admin.
 */
export async function afterOrderPlaced(orderId: string): Promise<void> {
  try {
    await (await import('@/lib/warehouses/routing')).autoAssignOnPlacement(orderId).catch(() => {})
    if ((await defaultOrderStatus()) !== 'processing') return
    const moved = await moveToProcessing(orderId)
    if (moved) await afterProcessing(orderId)
  } catch (err) {
    console.error('[placement]', orderId, (err as Error)?.message)
  }
}

type OrderRow = { id: string; order_number: string; status: string; user_id: string | null; source: string | null; physical: number; awaits_payment?: boolean }

/** A confirmed order leaves the stock and becomes processing, in one transaction. `check` may keep it where it is. */
async function takeToProcessing(orderId: string, check: (o: OrderRow, client: PoolClient, keepsStock: boolean) => Promise<boolean>): Promise<boolean> {
  const { inventoryValidationEnabled } = await getFeatureFlags()
  const moved = await withTransaction(async client => {
    const r = await client.query<OrderRow>(
      `SELECT o.id, o.order_number, o.status, o.user_id, o.source, ${awaitsPayment()} AS awaits_payment,
              (SELECT count(*)::int FROM order_items oi WHERE oi.order_id = o.id AND oi.is_digital IS NOT TRUE) AS physical
         FROM orders o WHERE o.id = $1 FOR UPDATE`,
      [orderId]
    )
    const o = r.rows[0]
    if (!o || o.status !== 'confirmed' || !(await check(o, client, !!inventoryValidationEnabled))) return false
    // Serials and batches are picked FEFO, as for marketplace orders; the admin's picker is for manual moves.
    if (inventoryValidationEnabled) await deductOrderStock(orderId, {}, client)
    await client.query(`UPDATE orders SET status = 'processing', updated_at = NOW() WHERE id = $1`, [orderId])
    return true
  })
  if (!moved) return false
  await assignInvoiceNumber(null, orderId).catch(err => console.error('[placement] invoice number', orderId, (err as Error)?.message))
  await completeAutoTask('process_confirmed', orderId).catch(() => {})
  return true
}

/** Why an order can't ship yet: an `admin.api` message (`startProcessing.*`) and what it names. */
export interface NotStarted {
  why: 'address' | 'serials' | 'serialsNotTaken' | 'stock'
  values?: Record<string, string>
}

/**
 * An order shipped straight from confirmed (the store's own carrier, a courier booked in the chat) starts processing
 * first, as with the admin's button: its goods leave the stock and its invoice gets its number. Null when it may ship.
 */
export async function startProcessing(orderId: string): Promise<NotStarted | null> {
  if (await hasPendingAddressChange(orderId)) return { why: 'address' }
  let stop: NotStarted | null = null
  try {
    await takeToProcessing(orderId, async (_, client, keepsStock) => {
      if (keepsStock) stop = await stockStop(client, orderId, 'serials')
      return !stop
    })
  } catch (err) {
    if (!(err instanceof InsufficientStockError)) throw err
    stop = { why: 'stock', values: { items: err.message } }
  }
  if (!stop) await completeAutoTask('stock_short', orderId).catch(() => {})
  return stop
}

/**
 * An order on processing whose goods never left the stock (made so before this step took them) takes them before it
 * ships, as startProcessing does; deductOrderStock books nothing twice. Marketplace orders follow their own events.
 */
export async function takeMissingStock(orderId: string): Promise<NotStarted | null> {
  if (!(await getFeatureFlags()).inventoryValidationEnabled) return null
  try {
    return await withTransaction(async client => {
      const o = (await client.query<{ status: string; source: string | null }>(`SELECT status, source FROM orders WHERE id = $1 FOR UPDATE`, [orderId])).rows[0]
      if (o?.status !== 'processing' || ORDER_CHANNELS.some(c => c === o.source)) return null
      const stop = await stockStop(client, orderId, 'serialsNotTaken')
      if (!stop) await deductOrderStock(orderId, {}, client)
      return stop
    })
  } catch (err) {
    if (!(err instanceof InsufficientStockError)) throw err
    return { why: 'stock', values: { items: err.message } }
  }
}

/** Before an order ships: a confirmed one starts processing, one on processing takes the goods it never took. */
export async function readyToShip(orderId: string, status: string): Promise<NotStarted | null> {
  if (status === 'confirmed') return startProcessing(orderId)
  return status === 'processing' ? takeMissingStock(orderId) : null
}

// What keeps the goods not yet taken from leaving: serial numbers, which the packer picks, or too little stock.
async function stockStop(client: PoolClient, orderId: string, serials: NotStarted['why']): Promise<NotStarted | null> {
  const { rows } = await client.query<CheckoutLine & { product_id: string; serialized: boolean }>(
    `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, oi.product_name, oi.variant_name, oi.sub_variant_name, oi.quantity, oi.buy_unit,
            oi.sold_unit, oi.sold_unit_factor, oi.base_quantity, p.serialized
       FROM order_items oi JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1 AND oi.is_digital IS NOT TRUE
        AND NOT EXISTS (SELECT 1 FROM inventory_transactions it
                         WHERE it.reference_type = 'order' AND it.reference_id = oi.order_id AND it.transaction_type = 'sale')`,
    [orderId]
  )
  if (rows.some(r => r.serialized)) return { why: serials }
  const short = await checkLineStock(client, rows)
  return short.length ? { why: 'stock', values: { items: short.map(s => `${s.label} (${s.available_base}/${s.required_base})`).join(', ') } } : null
}

async function moveToProcessing(orderId: string): Promise<boolean> {
  try {
    // Only a physical order from the storefront, and none still to be paid; all-digital orders are granted at payment.
    return await takeToProcessing(orderId, async o => !!o.physical && !o.awaits_payment && (!o.source || o.source === 'online'))
  } catch (err) {
    if (!(err instanceof InsufficientStockError)) throw err
    const o = await queryOne<OrderRow>(`SELECT id, order_number, status, user_id, source, 0 AS physical FROM orders WHERE id = $1`, [orderId])
    if (o?.user_id) {
      await createAutoTask({
        userId: o.user_id,
        sourceKind: 'stock_short',
        sourceRefId: orderId,
        title: `Not enough stock to start processing #${o.order_number}`,
        description: `The order stayed confirmed. ${err.message}. Restock or adjust the order, then move it to processing.`,
        priority: 'high',
        dueInDays: 0,
      })
    }
    return false
  }
}

/**
 * An order just reached processing (by the default or an admin's move): create its shipment when "Create the
 * shipment automatically" is on. Returns the AWB, an error to show, or null when it was not attempted.
 */
export async function afterProcessing(orderId: string): Promise<{ awb: string } | { error: string } | null> {
  try {
    const autoAwbEnabled = await getFeatureFlags().then(f => !!f.autoAwbEnabled).catch(() => false)
    if (!autoAwbEnabled) return null
    const o = await queryOne<{ order_number: string; user_id: string | null; awb_number: string | null; status: string; source: string | null; physical: number; payment_mode?: string | null; payment_status?: string }>(
      `SELECT o.order_number, o.user_id, o.awb_number, o.status, o.source, o.payment_mode, o.payment_status,
              (SELECT count(*)::int FROM order_items oi WHERE oi.order_id = o.id AND oi.is_digital IS NOT TRUE) AS physical
         FROM orders o WHERE o.id = $1`,
      [orderId]
    )
    if (!o || o.status !== 'processing' || o.awb_number || !o.physical || (o.source && o.source !== 'online')) return null
    // An unchecked bank transfer or manual-method payment ships nothing by itself; approving the proof comes back here.
    if ((o.payment_mode === 'bank_transfer' || o.payment_mode === 'manual_method') && o.payment_status !== 'paid') return null
    const { createOrderShipment } = await import('@/lib/shipping/create-shipment')
    const r = await createOrderShipment(orderId, { pickupLocation: await (await import('@/lib/warehouses/provider-sync')).pickupLocationForOrder(orderId).catch(() => null) })
    const awb = r.ok ? String((r.body as { awb?: unknown }).awb ?? '') : ''
    if (r.ok && awb) return { awb }
    const b = r.body as { error?: unknown; details?: unknown }
    const reason = [b.error, b.details].filter(x => typeof x === 'string' && x).join(': ') || 'Delhivery did not register the shipment'
    if (o.user_id) {
      await createAutoTask({
        userId: o.user_id,
        sourceKind: 'create_shipment',
        sourceRefId: orderId,
        title: `Create the shipment for #${o.order_number}`,
        description: `It wasn't created automatically: ${reason}. Use Create shipment on the order.`,
        priority: 'high',
        dueInDays: 0,
      })
    }
    return { error: reason }
  } catch (err) {
    console.error('[placement] shipment', orderId, (err as Error)?.message)
    return { error: 'The shipment could not be created automatically.' }
  }
}
