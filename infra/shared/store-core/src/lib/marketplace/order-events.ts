import { createAdminNotification } from '@/lib/shared/admin-notify'
import { flagAjioCreditNote, flagCreditNote, recordPurchaseOrder } from './purchase-order'
import { availabilityMoved } from './order-state'
import { recordMarketplaceReturn } from './returns'
import { pushStockAfterOrderEvent } from './stock'
import type { UpsertOutcome } from './upsert'
import { CHANNEL_LABEL, type NormalizedOrder } from './types'

const NOT_YET_SHIPPED = new Set(['created', 'accepted', 'packed', 'ready_to_dispatch'])

/** Staff hear about a new order not yet shipped; older ones pulled in by an import stay quiet. */
async function tellStaff(order: NormalizedOrder, outcome: UpsertOutcome): Promise<void> {
  if (!outcome.created || !NOT_YET_SHIPPED.has(outcome.status)) return
  await createAdminNotification({
    type: 'marketplace_order',
    category: 'orders',
    title: `New ${CHANNEL_LABEL[order.channel]} order ${outcome.orderNumber}`,
    link: `/admin/orders/${outcome.orderId}`,
    entityType: 'order',
    entityId: outcome.orderId,
    scope: 'orders:read',
  })
}

/** What an order event carries beyond the order itself: AJIO's purchase order and invoice, and
 * returns. Runs after the upsert; throwing leaves the event pending for a retry. */
export async function afterOrderEvent(order: NormalizedOrder, outcome: UpsertOutcome): Promise<void> {
  // First: a retry would see the order as already there.
  await tellStaff(order, outcome)
  await recordPurchaseOrder(order)
  await flagAjioCreditNote(order, outcome)
  await recordMarketplaceReturn(order, outcome)
  if (order.creditNote && outcome.applied && outcome.orderId) await flagCreditNote(order.channel, outcome.orderId, order.creditNote, outcome.orderNumber)
  if (availabilityMoved(outcome)) pushStockAfterOrderEvent()
}
