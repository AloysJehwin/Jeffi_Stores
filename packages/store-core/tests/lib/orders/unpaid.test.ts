// Returns on orders that aren't paid: whether the money came in, and what a return of part of one waits to give back.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: async () => ({ returnStandardCharge: 100 }) }))

import { closedUnpaid, isPaid, payingStatus, unpaidPart } from '@/lib/orders/unpaid'

const order = { id: 'o1', total_amount: '10000', payment_status: 'unpaid', original_order_id: null as string | null }
const request = { id: 'rr1', type: 'refund', status: 'received', items: [{ refund_amount: '1000' }] }
/** Whether this request with the completed ones brings back every line, as the database would answer. */
const allBack = (yes: boolean) => db.queryOne.mockImplementation(async (sql: string) => (sql.includes('AS all_back') ? { all_back: yes } : null))

describe('returns on orders that are not paid', () => {
  beforeEach(() => {
    db.queryOne.mockReset()
  })

  it('counts paid, cash collected and refunded as paid; anything else, cash on delivery to come included, as not', () => {
    expect(['paid', 'cod_collected', 'refunded'].map(isPaid)).toEqual([true, true, true])
    expect(['unpaid', 'cod_pending', 'partial', 'pending', null].map(isPaid)).toEqual([false, false, false, false, false])
  })

  it("reads a replacement's payment on the order it replaced", async () => {
    expect(await payingStatus({ payment_status: 'unpaid' })).toBe('unpaid')
    expect(db.queryOne).not.toHaveBeenCalled()
    db.queryOne.mockResolvedValueOnce({ payment_status: 'paid' })
    expect(await payingStatus({ payment_status: 'paid', original_order_id: 'o0' })).toBe('paid')
    expect(db.queryOne).toHaveBeenCalledWith(expect.stringContaining('FROM orders WHERE id = $1'), ['o0'])
  })

  it('a return of 1 of 10 on credit waits for the payment, then gives back 900 after the 100 charge', async () => {
    allBack(false)
    expect(await unpaidPart(order, request)).toEqual({ amount: 900 })
    expect(db.queryOne).toHaveBeenCalledWith(expect.stringContaining('AS all_back'), ['o1', 'rr1'])
  })

  it('says nothing when every line comes back, the order is paid, or the request is no refund in progress', async () => {
    allBack(true)
    expect(await unpaidPart(order, request)).toBeNull()
    allBack(false)
    expect(await unpaidPart({ ...order, payment_status: 'paid' }, request)).toBeNull()
    expect(await unpaidPart(order, { ...request, type: 'replacement' })).toBeNull()
    expect(await unpaidPart(order, { ...request, status: 'completed' })).toBeNull()
    expect(await unpaidPart(order, { ...request, status: 'rejected' })).toBeNull()
    // A whole-order request from before lines were kept: no part of it to wait for.
    expect(await unpaidPart(order, { ...request, items: [] })).toBeNull()
    expect(await unpaidPart(order, null)).toBeNull()
  })

  it('says nothing is owed once a refund return closed on an order nothing was paid for', async () => {
    expect(await closedUnpaid(order, { type: 'refund', status: 'completed' })).toBe(true)
    expect(await closedUnpaid({ ...order, payment_status: 'cod_pending' }, { type: 'refund', status: 'completed' })).toBe(true)
    expect(await closedUnpaid({ ...order, payment_status: 'paid' }, { type: 'refund', status: 'completed' })).toBe(false)
    expect(await closedUnpaid(order, { type: 'refund', status: 'received' })).toBe(false)
    expect(await closedUnpaid(order, { type: 'replacement', status: 'completed' })).toBe(false)
    expect(await closedUnpaid(order, null)).toBe(false)
  })

  it('never asks more than the order cost, nor less than nothing', async () => {
    allBack(false)
    expect(await unpaidPart({ ...order, total_amount: '600' }, request)).toEqual({ amount: 500 })
    expect(await unpaidPart(order, { ...request, items: [{ refund_amount: '60' }] })).toEqual({ amount: 0 })
  })
})
