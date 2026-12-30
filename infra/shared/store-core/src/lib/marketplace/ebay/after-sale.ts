import { eventKey, type PushEvent } from '../adapter'
import type { ReturnInfo, ReturnStatus } from '../types'
import { EbayError, unionResult, type EbayClient } from './client'

// Cancellations and returns through eBay's GraphQL calls (the Post-Order API ends 30 June 2027). Input
// goes only as variables; every answer is a union, so __typename is always asked. A refund happens only
// when staff press the button after a question that names the sum in the buyer's currency: quoteRefund
// gives that sum, refundReturn sends it.

type Obj = Record<string, any>
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])

// The texts sent to eBay, in one place. Operation and field names are eBay's documented ones; the names
// of success members of mutation unions are not published, so mutations check for an error member only.
export const EBAY_GQL = {
  returns: `query SellerOrderReturns($input: SellerOrderReturnsInput!) { sellerOrderReturns(input: $input) { __typename
  ... on SellerOrderReturns { pagination { nextCursor } orderReturns { returnId requestedAt status { code displayText }
    returnLineItems { returnLineItemId requestedQuantity returnNote returnReason { code displayText }
      orderLineItem { orderLineItemId orderReference { orderId } } }
    sellerAvailableActions { respondByAction { responseDueAt respondAction { code } } secondaryActions { code } } } } } }`,
  returnOne: `query OrderReturn($input: OrderReturnInput!) { orderReturn(input: $input) { __typename
  ... on OrderReturn { returnId requestedAt status { code displayText }
    returnLineItems { returnLineItemId requestedQuantity returnNote returnReason { code displayText }
      orderLineItem { orderLineItemId orderReference { orderId } } } } } }`,
  approveReturn: `mutation ApproveReturn($input: ApproveReturnInput!) { approveReturn(input: $input) { __typename } }`,
  declineReturn: `mutation DeclineReturn($input: DeclineReturnInput!) { declineReturn(input: $input) { __typename } }`,
  recordReturnReceived: `mutation RecordReturnReceived($input: RecordReturnReceivedInput!) { recordReturnReceived(input: $input) { __typename } }`,
  processReturnRefund: `mutation ProcessReturnRefund($input: ProcessReturnRefundInput!) { processReturnRefund(input: $input) { __typename } }`,
  keepItemPartialRefund: `mutation ProposeKeepItemWithPartialRefund($input: ProposeKeepItemWithPartialRefundInput!) { proposeKeepItemWithPartialRefund(input: $input) { __typename } }`,
  approveCancellation: `mutation ApproveContractCancellation($input: ApproveContractCancellationInput!) { approveContractCancellation(input: $input) { __typename } }`,
  declineCancellation: `mutation DeclineContractCancellation($input: DeclineContractCancellationInput!) { declineContractCancellation(input: $input) { __typename } }`,
  createCancellation: `mutation CreateOrderCancellation($input: CreateOrderCancellationInput!) { createOrderCancellation(input: $input) { __typename } }`,
} as const

/** Reasons a seller may give for cancelling (eBay's enum). */
export const CANCEL_REASONS = ['BUYER_REQUESTED', 'OUT_OF_STOCK', 'SHIPPING_ADDRESS_ISSUES', 'UNPAID_CONTRACT'] as const
export type CancelReason = (typeof CANCEL_REASONS)[number]

/** Why part of a refund is held back (not verified: eBay's enum is not published in full). */
export const WITHHOLD_REASONS = ['RETURNED_ITEM_DAMAGED', 'RETURNED_ITEM_USED', 'RETURNED_ITEM_MISSING_PARTS', 'OTHER'] as const
export type WithholdReason = (typeof WITHHOLD_REASONS)[number]

/** A mutation's union answer: an error member becomes a sentence, anything else is done. */
export function mutationDone(node: unknown, what: string): void {
  const t = String((node as Obj)?.__typename ?? '')
  if (!t) throw new EbayError(`eBay gave no answer to ${what}. Try again shortly.`, 200)
  if (/error|fail|invalid|notfound|notallowed|denied/i.test(t)) throw new EbayError(`eBay could not ${what} (${t.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}).`, 200)
}

/** Return status words to ours, by what they say (the code list is not published in full). */
export function returnStatusOf(code: string | null | undefined): ReturnStatus {
  const c = String(code ?? '').toUpperCase()
  if (/CANCEL|DECLINED|DENIED|WITHDRAW/.test(c)) return 'cancelled'
  if (/CLOSED|REFUND(ED)?_?(ISSUED|DONE|COMPLETED)?$|COMPLETED/.test(c)) return 'closed'
  if (/RECEIVED|DELIVERED/.test(c)) return 'received'
  if (/SHIPPED|TRANSIT/.test(c)) return 'in_transit'
  return 'initiated'
}

export interface EbayReturn {
  returnId: string
  orderId: string | null
  status: ReturnStatus
  statusCode: string | null
  requestedAt: string | null
  respondBy: string | null
  reason: string | null
  lines: { returnLineItemId: string; orderLineItemId: string; quantity: number }[]
}

export function parseReturn(r: Obj): EbayReturn {
  const lines = arr(r.returnLineItems).map(l => ({ returnLineItemId: String(l.returnLineItemId ?? ''), orderLineItemId: String(l.orderLineItem?.orderLineItemId ?? ''), quantity: Number(l.requestedQuantity) || 1 }))
  const first = arr(r.returnLineItems)[0]
  return {
    returnId: String(r.returnId ?? ''),
    orderId: first?.orderLineItem?.orderReference?.orderId ?? null,
    status: returnStatusOf(r.status?.code),
    statusCode: r.status?.code ?? null,
    requestedAt: r.requestedAt ?? null,
    respondBy: r.sellerAvailableActions?.respondByAction?.responseDueAt ?? null,
    reason: first?.returnReason?.displayText ?? first?.returnReason?.code ?? null,
    lines,
  }
}

export function returnInfoOf(r: EbayReturn, refundAmount?: number | null): ReturnInfo {
  const pieces: Record<string, number> = {}
  for (const l of r.lines) pieces[l.orderLineItemId] = (pieces[l.orderLineItemId] ?? 0) + l.quantity
  return { externalReturnId: r.returnId, type: 'customer', status: r.status, reason: r.reason, lineIds: Object.keys(pieces), pieces, refundAmount: refundAmount ?? null, trackingNumber: null }
}

const CLOSED_DAYS = 30

export type AfterSale = ReturnType<typeof ebayAfterSale>

export function ebayAfterSale(client: EbayClient, site: string) {
  const call = (query: string, input: Obj, operation: string) => client.graphql({ query, variables: { input }, site, operation })

  return {
    /** Returns waiting on the seller and those under way, all pages. */
    async returns(presets: string[] = ['AWAITING_ACTION_FROM_SELLER', 'IN_PROGRESS', 'CLOSED'], now = Date.now()): Promise<EbayReturn[]> {
      const out: EbayReturn[] = []
      // Closed and withdrawn ones only from the last 30 days, newest first: enough to close ours.
      const since = now - CLOSED_DAYS * 86_400_000
      for (const preset of presets) {
        const closed = preset === 'CLOSED'
        let cursor: string | null = null
        for (let page = 0; page < 20; page++) {
          const input: Obj = cursor
            ? { nextPage: { cursor }, pagination: { maxPageSize: 50 } }
            : { initialPage: { filter: { presets: preset }, sort: { sortField: 'REQUESTED_AT', sortOrder: closed ? 'DESC' : 'ASC' } }, pagination: { maxPageSize: 50 } }
          const data = await call(EBAY_GQL.returns, input, 'sellerOrderReturns')
          const r = unionResult<Obj>(data?.sellerOrderReturns, 'SellerOrderReturns')
          const list = arr(r.orderReturns).map(parseReturn)
          const recent = closed ? list.filter(x => !x.requestedAt || Date.parse(x.requestedAt) >= since) : list
          out.push(...recent)
          cursor = r.pagination?.nextCursor ?? null
          if (!cursor || recent.length < list.length) break
        }
      }
      return [...new Map(out.map(r => [r.returnId, r])).values()]
    },
    async returnById(returnId: string): Promise<EbayReturn> {
      const data = await call(EBAY_GQL.returnOne, { returnId }, 'orderReturn')
      return parseReturn(unionResult<Obj>(data?.orderReturn, 'OrderReturn'))
    },
    async approveReturn(returnId: string, note?: string) {
      mutationDone((await call(EBAY_GQL.approveReturn, { returnId, ...(note ? { approvalNote: note.slice(0, 500) } : {}) }, 'approveReturn'))?.approveReturn, 'accept the return')
    },
    async declineReturn(returnId: string, note: string) {
      if (!note.trim()) throw new EbayError('Say why the return is refused: eBay shows it to the buyer.', 0)
      mutationDone((await call(EBAY_GQL.declineReturn, { returnId, declinationNote: note.slice(0, 500) }, 'declineReturn'))?.declineReturn, 'refuse the return')
    },
    async returnReceived(returnId: string) {
      mutationDone((await call(EBAY_GQL.recordReturnReceived, { returnId }, 'recordReturnReceived'))?.recordReturnReceived, 'record the item as received')
    },
    /** Whole refund (withheld 0) or part (a percentage of the item price held back, with a reason). */
    async refundReturn(r: EbayReturn, opts: { withholdPercent?: number; reason?: WithholdReason; keepShipping?: boolean } = {}) {
      const pct = Math.min(100, Math.max(0, Math.round(opts.withholdPercent ?? 0)))
      if (pct > 0 && !opts.reason) throw new EbayError('Choose why part of the refund is held back.', 0)
      const input = {
        returnId: r.returnId,
        returnLineItemRefundWithholdings: r.lines.map(l => ({
          returnLineItemId: l.returnLineItemId,
          withholdPercentageOnItemPrice: pct,
          withholdReturnRefundReason: pct > 0 ? opts.reason : 'OTHER',
          withholdShippingCostFromRefund: !!opts.keepShipping,
        })),
      }
      mutationDone((await call(EBAY_GQL.processReturnRefund, input, 'processReturnRefund'))?.processReturnRefund, 'refund the return')
    },
    /** The buyer keeps the item and gets part of the price back. */
    async keepItemPartialRefund(r: EbayReturn, refundPercent: number) {
      const pct = Math.min(100, Math.max(1, Math.round(refundPercent)))
      const input = { returnId: r.returnId, keepItemPartialRefundTerms: r.lines.map(l => ({ returnLineItemId: l.returnLineItemId, itemPriceRefundPercentage: pct, itemShippingPriceWaived: false })) }
      mutationDone((await call(EBAY_GQL.keepItemPartialRefund, input, 'proposeKeepItemWithPartialRefund'))?.proposeKeepItemWithPartialRefund, 'offer a part refund')
    },
    async approveCancellation(cancellationId: string) {
      mutationDone((await call(EBAY_GQL.approveCancellation, { cancellationId, relistAllItems: false }, 'approveContractCancellation'))?.approveContractCancellation, 'accept the cancellation')
    },
    /** Refusing is only allowed once shipped: eBay wants the tracking. */
    async declineCancellation(cancellationId: string, shipped: { shippedAt: string; carrier: string; trackingNumber: string }) {
      const input = { cancellationId, fulfillmentDetails: { shippedAt: shipped.shippedAt, shipmentTrackingDetails: [{ shippingCarrier: shipped.carrier, trackingNumber: shipped.trackingNumber }] } }
      mutationDone((await call(EBAY_GQL.declineCancellation, input, 'declineContractCancellation'))?.declineContractCancellation, 'refuse the cancellation')
    },
    /** The seller cancels the whole order; eBay refunds the buyer. */
    async cancelOrder(orderId: string, reason: CancelReason) {
      if (!CANCEL_REASONS.includes(reason)) throw new EbayError('Choose why the order is cancelled.', 0)
      mutationDone((await call(EBAY_GQL.createCancellation, { orderId, contractCancellationReason: reason, relistAllItems: false }, 'createOrderCancellation'))?.createOrderCancellation, 'cancel the order')
    },
  }
}

export interface RefundQuote {
  currency: string
  /** What the buyer gets back, in the buyer's currency. */
  amount: number
  /** Held back, in the same currency. */
  withheld: number
}

/** The sum the confirmation question names, in the buyer's currency, from the order as eBay holds it. */
export function quoteRefund(order: Obj, r: EbayReturn, opts: { withholdPercent?: number; keepShipping?: boolean } = {}): RefundQuote {
  // Whole percent, as eBay takes it; integer maths keeps the cents exact.
  const pct = Math.min(100, Math.max(0, Math.round(opts.withholdPercent ?? 0)))
  let cents = 0
  let held = 0
  let currency = ''
  for (const l of r.lines) {
    const li = arr(order.lineItems).find(x => String(x.lineItemId) === l.orderLineItemId)
    if (!li) continue
    currency ||= String(li.lineItemCost?.currency ?? '')
    const qty = Math.max(1, Number(li.quantity) || 1)
    const item = Math.round((Number(li.lineItemCost?.value) * 100 * Math.min(l.quantity, qty)) / qty)
    const ship = opts.keepShipping ? 0 : Math.round(Number(li.deliveryCost?.shippingCost?.value ?? 0) * 100)
    const keep = Math.round((item * pct) / 100)
    cents += item - keep + ship
    held += keep
  }
  if (!currency) throw new EbayError('The return names no item of this order. Refresh the order and try again.', 0)
  return { currency, amount: cents / 100, withheld: held / 100 }
}

export const returnEvent = (r: EbayReturn): PushEvent => ({
  key: eventKey('ebay', 'return', r.returnId, r.statusCode ?? ''),
  type: 'return',
  externalOrderId: r.orderId,
  occurredAt: r.requestedAt,
  payload: { orderReturn: r },
})
