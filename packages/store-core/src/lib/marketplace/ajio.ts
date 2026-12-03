import type { MarketplaceCreds } from '@/lib/integrations/resolve'
import { AdapterUnavailableError, type MarketplaceAdapter } from './adapter'
import { eventsFrom, normalizeRecord, type PushMap } from './mapping'

// AJIO (dropship). AJIO publishes no seller API: sellers work in Seller Central and its Excel files,
// and API users are enabled by AJIO for integration partners with unpublished specs. So nothing here
// calls AJIO. Orders, shipments and returns come in from the downloaded reports (ajio-reports.ts) or a
// push in the shape below; stock goes out as a file (ajio-stock-file.ts).

export const AJIO_NO_API = 'AJIO gives sellers no API: do this on AJIO Seller Central.'

// Unconfirmed: every key and status code. The report import builds records in this shape.
export const AJIO_MAP = {
  push: {
    list: ['orders', 'data', 'shipments'],
    eventId: ['eventId', 'messageId', 'event_id'],
    eventType: ['eventType', 'event'],
    orderId: ['orderId', 'customerOrderId', 'orderNumber'],
    status: ['orderStatus', 'status'],
    eventAt: ['eventTime', 'updatedAt', 'statusUpdatedOn'],
    placedAt: ['orderDate', 'createdAt', 'orderCreatedOn'],
    acceptBy: ['acceptBy', 'confirmBy', 'slaConfirmBy'],
    dispatchBy: ['dispatchBy', 'shipBy', 'slaShipBy'],
    total: ['orderTotal', 'totalAmount', 'netAmount'],
    invoiceRef: ['customerInvoiceNumber', 'b2cInvoiceNumber', 'invoiceNumber'],
    city: ['shippingAddress.city', 'deliveryAddress.city', 'city'],
    state: ['shippingAddress.state', 'deliveryAddress.state', 'state'],
    postalCode: ['shippingAddress.pincode', 'deliveryAddress.pincode', 'pincode'],
    lines: ['orderLines', 'items', 'lineItems'],
    packetId: ['shipmentId', 'packetId', 'packageId'],
    tracking: ['awbNumber', 'trackingNumber'],
    courier: ['courierName', 'courier', 'logisticsPartner'],
    trackingUrl: ['trackingUrl'],
    manifestId: ['manifestId', 'manifestNumber'],
    line: {
      id: ['orderLineId', 'lineId', 'itemId'],
      sku: ['sellerSku', 'skuCode', 'sku', 'ean'],
      styleId: ['styleCode', 'styleId'],
      title: ['productName', 'title', 'description'],
      size: ['size'],
      colour: ['colour', 'color'],
      quantity: ['quantity', 'qty'],
      price: ['sellingPrice', 'unitPrice', 'price'],
      tax: ['taxAmount', 'tax'],
      mrp: ['mrp'],
      status: ['status', 'lineStatus'],
    },
    return: {
      id: ['returnId', 'return.returnId', 'rtoId'],
      type: ['returnType', 'return.type'],
      status: ['returnStatus', 'return.status'],
      reason: ['returnReason', 'return.reason'],
      lineIds: ['returnLineIds', 'return.lineIds'],
      refund: ['refundAmount', 'return.refundAmount'],
      tracking: ['returnAwbNumber', 'return.awbNumber'],
    },
    po: {
      number: ['poNumber', 'purchaseOrder.poNumber', 'po.number'],
      date: ['poDate', 'purchaseOrder.poDate', 'po.date'],
      amount: ['poAmount', 'purchaseOrder.poAmount', 'po.amount'],
      buyerGstin: ['buyerGstin', 'purchaseOrder.buyerGstin', 'billTo.gstin'],
      buyerName: ['buyerName', 'purchaseOrder.buyerName', 'billTo.name'],
    },
    statuses: {
      CREATED: 'created',
      NEW: 'created',
      PENDING: 'created',
      CONFIRMED: 'accepted',
      ACCEPTED: 'accepted',
      PACKED: 'packed',
      PO_CREATED: 'packed',
      READY_TO_SHIP: 'ready_to_dispatch',
      READY_TO_DISPATCH: 'ready_to_dispatch',
      RTD: 'ready_to_dispatch',
      MANIFESTED: 'ready_to_dispatch',
      SHIPPED: 'shipped',
      DISPATCHED: 'shipped',
      IN_TRANSIT: 'shipped',
      DELIVERED: 'delivered',
      CANCELLED: 'cancelled',
      CANCELED: 'cancelled',
      REJECTED: 'rejected',
      RTO: 'returned',
      RTO_INITIATED: 'returned',
      RTO_DELIVERED: 'returned',
      RETURN: 'returned',
      RETURNED: 'returned',
      RETURN_INITIATED: 'returned',
    },
    returnStatuses: {
      INITIATED: 'initiated',
      CREATED: 'initiated',
      PICKED_UP: 'in_transit',
      IN_TRANSIT: 'in_transit',
      RECEIVED: 'received',
      DELIVERED: 'received',
      CLOSED: 'closed',
      CANCELLED: 'cancelled',
    },
  } satisfies PushMap,
  // The seller's own B2B invoice to AJIO, when AJIO or the seller has already numbered it.
  supplierInvoice: { number: ['supplierInvoiceNumber'], date: ['supplierInvoiceDate'] },
} as const

const noApi = () => Promise.reject(Object.assign(new AdapterUnavailableError('ajio', AJIO_NO_API), { status: 409 }))

/** The AJIO adapter outside mock mode: reads what is imported or pushed, never calls AJIO. */
export function ajioAdapter(creds: Pick<MarketplaceCreds, 'mode' | 'fields'>): MarketplaceAdapter {
  return {
    channel: 'ajio',
    mode: creds.mode === 'sandbox' ? 'sandbox' : 'live',
    fileOnly: true,
    async test() {
      return creds.fields?.pob_id
        ? { ok: true, message: 'Saved. AJIO has no seller API, so nothing is checked with AJIO.' }
        : { ok: false, message: 'Enter the POB ID.' }
    },
    parsePush(body) {
      return eventsFrom('ajio', body, AJIO_MAP.push)
    },
    normalize(event) {
      return normalizeRecord('ajio', AJIO_MAP.push, event.payload, event)
    },
    async ack() {},
    pushInventory: noApi,
    orderAction: noApi,
    document: noApi,
  }
}
