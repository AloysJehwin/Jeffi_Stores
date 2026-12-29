import { describe, it, expect, vi, beforeEach } from 'vitest'

// A store's own payment keeps its order's currency on tenant_transactions; a rupee row reads as before.
const cpQuery = vi.hoisted(() => vi.fn())
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: cpQuery }) }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: vi.fn() }))
vi.mock('@/lib/billing/margins', () => ({ loadMargins: vi.fn(), withPlatformMargin: vi.fn() }))
vi.mock('@/lib/payments/razorpay-route', () => ({
  commissionPct: vi.fn(),
  fetchTransfer: vi.fn(),
  fetchTransfersForPayment: vi.fn(),
  fetchLinkedSettlement: vi.fn(),
  fetchTransfersForSettlement: vi.fn(),
  reverseTransfer: vi.fn(),
  transferToLinkedAccount: vi.fn(),
}))

import { recordCapturedPayment } from '@/lib/payments/route-settlement'

const STORE = '44444444-4444-4444-8444-444444444444'

beforeEach(() => {
  cpQuery.mockReset()
  cpQuery.mockResolvedValue({ rows: [{ id: 'tx-1' }] })
})

describe('recordCapturedPayment: the currency of a store payment', () => {
  it('leaves a rupee row to the column default, with its six parameters', async () => {
    expect(await recordCapturedPayment({ tenantId: STORE, orderRef: 'ORD-1', paymentId: 'pay_1', grossInr: 118, collectedOn: 'own' })).toBe('own')
    const [sql, params] = cpQuery.mock.calls[0]
    expect(sql).not.toContain(', currency)')
    expect(params).toEqual([STORE, 'ORD-1', 118, 'razorpay_own', false, 'pay_1'])
  })

  it('treats INR given by name as a rupee row', async () => {
    await recordCapturedPayment({ tenantId: STORE, orderRef: 'ORD-1', paymentId: 'pay_1', grossInr: 118, currency: 'inr', collectedOn: 'own' })
    expect(cpQuery.mock.calls[0][1]).toHaveLength(6)
  })

  it('tags a payment in another currency with it', async () => {
    const out = await recordCapturedPayment({ tenantId: STORE, orderRef: 'ORD-2', paymentId: 'man_2', grossInr: 118, currency: ' eur ', collectedOn: 'own', gateway: 'bank_transfer' })
    expect(out).toBe('own')
    const [sql, params] = cpQuery.mock.calls[0]
    expect(sql).toContain('occurred_at, currency)')
    expect(sql).toContain("now(), $7)")
    expect(params).toEqual([STORE, 'ORD-2', 118, 'bank_transfer', false, 'man_2', 'EUR'])
  })
})
