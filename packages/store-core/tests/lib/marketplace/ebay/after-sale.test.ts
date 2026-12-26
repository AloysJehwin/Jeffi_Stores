import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { clearTokenCache } from '@/lib/marketplace/http'
import { ebayAdapter } from '@/lib/marketplace/ebay/adapter'
import { quoteRefund, returnStatusOf, type EbayReturn } from '@/lib/marketplace/ebay/after-sale'
import { connectedFields, fakeEbay, withTokens, type FakeEbay } from './fake-ebay'
import { usOrder } from './samples'

beforeEach(() => clearTokenCache())
afterEach(() => vi.unstubAllGlobals())

const standing = async () => ({ storeCurrency: 'INR', storeCountry: 'IN' })
const adapter = () => ebayAdapter({ mode: 'live', fields: connectedFields() }, { perSecond: 0, retryDelays: [], standing, rateSource: async () => 84 })

// sellerOrderReturns / orderReturn answers in the documented form.
const orderReturn = {
  returnId: '5000012345',
  requestedAt: '2026-12-28T08:00:00.000Z',
  status: { code: 'RETURN_REQUESTED', displayText: 'Return requested' },
  returnLineItems: [
    { returnLineItemId: 'RL-1', requestedQuantity: 1, returnNote: 'Too small', returnReason: { code: 'NO_LONGER_NEED_ITEM', displayText: 'Doesn\'t fit' }, orderLineItem: { orderLineItemId: '10001', orderReference: { orderId: '12-34567-89012' } } },
  ],
  sellerAvailableActions: { respondByAction: { responseDueAt: '2026-12-31T08:00:00.000Z', respondAction: { code: 'APPROVE' } }, secondaryActions: [{ code: 'DECLINE' }] },
}

function graphql(fake: FakeEbay, answers: Record<string, (vars: any) => unknown>) {
  return fake.on('POST', '/graphql', c => {
    const op = Object.keys(answers).find(k => c.body.query.includes(`${k}(input`))
    if (!op) return { errors: [{ message: `no fake for ${c.body.query.slice(0, 40)}` }] }
    return { data: { [op]: answers[op](c.body.variables.input) } }
  })
}

describe('eBay cancellations', () => {
  it('the seller cancels with a reason eBay knows; without one staff are asked', async () => {
    const fake = withTokens(fakeEbay())
    graphql(fake, { createOrderCancellation: () => ({ __typename: 'CreateOrderCancellationSuccess' }) })
    const a = adapter()
    expect(await a.orderAction({ action: 'cancel', externalOrderId: '12-34567-89012', reason: 'OUT_OF_STOCK' })).toEqual({ ok: true, status: 'cancelled' })
    const sent = fake.callsTo('POST', '/graphql')[0]
    expect(sent.url.origin).toBe('https://graphqlapi.ebay.com')
    expect(sent.headers['x-ebay-c-marketplace-id']).toBe('EBAY_US')
    expect(sent.body.variables.input).toEqual({ orderId: '12-34567-89012', contractCancellationReason: 'OUT_OF_STOCK', relistAllItems: false })
    expect(sent.body.query).not.toContain('12-34567-89012')
    expect((await a.orderAction({ action: 'cancel', externalOrderId: 'x', reason: 'because' })).message).toMatch(/Choose why the order is cancelled/)
  })

  it('an error member of the answer becomes a sentence', async () => {
    const fake = withTokens(fakeEbay())
    graphql(fake, { createOrderCancellation: () => ({ __typename: 'CancellationNotAllowedError' }) })
    const r = await adapter().orderAction({ action: 'cancel', externalOrderId: '1', reason: 'BUYER_REQUESTED' })
    expect(r).toEqual({ ok: false, message: 'eBay could not cancel the order (cancellation not allowed error).' })
  })

  it('answers a buyer\'s request: accept, or refuse with the tracking of a parcel already sent', async () => {
    const fake = withTokens(fakeEbay())
    graphql(fake, { approveContractCancellation: () => ({ __typename: 'Done' }), declineContractCancellation: () => ({ __typename: 'Done' }) })
    const s = adapter().afterSale()
    await s.approveCancellation('C-1')
    await s.declineCancellation('C-2', { shippedAt: '2026-12-22T10:00:00.000Z', carrier: 'FedEx', trackingNumber: '771234567890' })
    const [a, d] = fake.callsTo('POST', '/graphql').map(c => c.body.variables.input)
    expect(a).toEqual({ cancellationId: 'C-1', relistAllItems: false })
    expect(d.fulfillmentDetails.shipmentTrackingDetails).toEqual([{ shippingCarrier: 'FedEx', trackingNumber: '771234567890' }])
  })
})

describe('eBay returns', () => {
  it('reads closed and withdrawn returns of the last 30 days to close ours, and tells staff when a site can\'t be read', async () => {
    const fake = withTokens(fakeEbay())
    const old = { ...orderReturn, returnId: 'R-OLD', requestedAt: '2026-10-01T00:00:00.000Z', status: { code: 'CLOSED' } }
    const fresh = { ...orderReturn, returnId: 'R-NEW', requestedAt: '2026-12-20T00:00:00.000Z', status: { code: 'WITHDRAWN' } }
    graphql(fake, { sellerOrderReturns: v => ({ __typename: 'SellerOrderReturns', pagination: { nextCursor: 'more' }, orderReturns: v.initialPage?.filter?.presets === 'CLOSED' ? [fresh, old] : [] }) })
    const got = await adapter().afterSale('EBAY_US').returns(undefined, Date.parse('2026-12-26T00:00:00Z'))
    expect(got.map(r => [r.returnId, r.status])).toEqual([['R-NEW', 'cancelled']])
    expect(returnStatusOf('CLOSED')).toBe('closed')
    const { returnPollFindings } = await import('@/lib/marketplace/ebay/job')
    expect(returnPollFindings({ EBAY_DE: 'eBay is down' })).toMatchObject([{ rule: 'ebay_returns_poll', key: 'ebay_returns_poll:EBAY_DE', severity: 'warning' }])
    const failed = vi.fn(async (..._: any[]) => {})
    const broken = withTokens(fakeEbay())
    broken.on('GET', '/sell/fulfillment/v1/order', () => ({ total: 0, orders: [] }))
    broken.on('POST', '/graphql', () => ({ errors: [{ message: 'down' }] }))
    await ebayAdapter({ mode: 'live', fields: connectedFields() }, { perSecond: 0, retryDelays: [], returnsPolled: failed } as any).pollOrders!(new Date('2026-12-27T00:00:00Z'))
    expect(failed.mock.calls.every(c => typeof c[1] === 'string')).toBe(true)
    expect(failed).toHaveBeenCalled()
  })

  it('a polled return comes into the store\'s own list against its order', async () => {
    const fake = withTokens(fakeEbay())
    fake.on('GET', '/sell/fulfillment/v1/order', () => ({ total: 0, orders: [] }))
    fake.on('GET', '/sell/fulfillment/v1/order/12-34567-89012', () => usOrder({ orderFulfillmentStatus: 'FULFILLED' }))
    graphql(fake, { sellerOrderReturns: v => ({ __typename: 'SellerOrderReturns', pagination: { nextCursor: null }, orderReturns: v.initialPage?.filter?.presets === 'AWAITING_ACTION_FROM_SELLER' ? [orderReturn] : [] }) })
    const a = adapter()
    const events = await a.pollOrders!(new Date('2026-12-27T00:00:00Z'))
    // US and DE are both polled, the return comes once per site that has it.
    const returns = events.filter(e => e.type === 'return')
    expect(returns.length).toBeGreaterThan(0)
    const read = await a.hydrate!(returns[0])
    const o = a.normalize(read)!
    // One of two pieces comes back: the order stays shipped, the return holds its piece under eBay's id.
    expect(o.status).toBe('shipped')
    expect(o.returnInfo).toEqual({ externalReturnId: '5000012345', type: 'customer', status: 'initiated', reason: 'Doesn\'t fit', lineIds: ['10001'], pieces: { '10001': 1 }, refundAmount: null, trackingNumber: null })
    const ret = (read.payload as any).orderReturn
    const every = [{ ...ret.lines[0], quantity: 2 }, { ...ret.lines[0], returnLineItemId: 'RL-2', orderLineItemId: '10002', quantity: 1 }]
    const all = a.normalize({ ...read, payload: { ...(read.payload as any), orderReturn: { ...ret, lines: every } } })!
    expect(all.status).toBe('returned')
    expect(o.externalOrderId).toBe('12-34567-89012')
  })

  it('accept, refuse with a reason, item received', async () => {
    const fake = withTokens(fakeEbay())
    graphql(fake, { approveReturn: () => ({ __typename: 'ApproveReturnSuccess' }), declineReturn: () => ({ __typename: 'Ok' }), recordReturnReceived: () => ({ __typename: 'Ok' }) })
    const a = adapter()
    expect(await a.returnAction!({ externalReturnId: '5000012345', action: 'approve' })).toEqual({ ok: true })
    expect((await a.returnAction!({ externalReturnId: '5000012345', action: 'reject' })).message).toMatch(/Say why the return is refused/)
    expect(await a.returnAction!({ externalReturnId: '5000012345', action: 'reject', note: 'Worn, tags removed' })).toEqual({ ok: true })
    // eBay has no check step: the check is recorded here and the stock follows.
    expect(await a.returnAction!({ externalReturnId: '5000012345', action: 'qc_pass' })).toEqual({ ok: true })
    expect(await a.returnAction!({ externalReturnId: '5000012345', action: 'qc_fail' })).toEqual({ ok: true })
    const { actionSpecs } = await import('@/lib/marketplace/order-actions')
    const offered = (status: any) => actionSpecs({ channel: 'ebay', status, logistics: 'self' }).map(x => x.action)
    expect(offered('created')).toEqual([])
    expect(offered('accepted')).toEqual(['ship'])
    expect(await a.returnAction!({ externalReturnId: '5000012345', action: 'receive' })).toEqual({ ok: true })
    expect(fake.callsTo('POST', '/graphql').map(c => c.body.variables.input)).toEqual([{ returnId: '5000012345' }, { returnId: '5000012345', declinationNote: 'Worn, tags removed' }, { returnId: '5000012345' }])
  })

  it('a part refund: the question names the sum in the buyer\'s currency, to the cent, then eBay is told', async () => {
    const ret: EbayReturn = { returnId: '5000012345', orderId: '12-34567-89012', status: 'received', statusCode: 'ITEM_RECEIVED', requestedAt: null, respondBy: null, reason: null, lines: [{ returnLineItemId: 'RL-1', orderLineItemId: '10001', quantity: 1 }] }
    // One of two shirts back (39.80 for two), 15% held back, shipping 12.00 refunded.
    expect(quoteRefund(usOrder(), ret, { withholdPercent: 15 })).toEqual({ currency: 'USD', amount: 28.91, withheld: 2.99 })
    expect(quoteRefund(usOrder(), ret, { keepShipping: true })).toEqual({ currency: 'USD', amount: 19.9, withheld: 0 })

    const fake = withTokens(fakeEbay())
    graphql(fake, { processReturnRefund: () => ({ __typename: 'ProcessReturnRefundSuccess' }) })
    const s = adapter().afterSale()
    await expect(s.refundReturn(ret, { withholdPercent: 15 })).rejects.toThrow(/Choose why part of the refund is held back/)
    await s.refundReturn(ret, { withholdPercent: 15, reason: 'RETURNED_ITEM_USED' })
    expect(fake.callsTo('POST', '/graphql')[0].body.variables.input).toEqual({
      returnId: '5000012345',
      returnLineItemRefundWithholdings: [{ returnLineItemId: 'RL-1', withholdPercentageOnItemPrice: 15, withholdReturnRefundReason: 'RETURNED_ITEM_USED', withholdShippingCostFromRefund: false }],
    })
  })

  it('reads return states by what they say', () => {
    expect(returnStatusOf('ITEM_SHIPPED')).toBe('in_transit')
    expect(returnStatusOf('ITEM_DELIVERED')).toBe('received')
    expect(returnStatusOf('CLOSED')).toBe('closed')
    expect(returnStatusOf('RETURN_REQUEST_DECLINED')).toBe('cancelled')
    expect(returnStatusOf('RETURN_REQUESTED')).toBe('initiated')
  })
})
