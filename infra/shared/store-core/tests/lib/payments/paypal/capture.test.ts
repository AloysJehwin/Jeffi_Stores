import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn() }))
vi.mock('@/lib/payments/route-settlement', async importOriginal => ({ ...(await importOriginal<any>()), recordCapturedPayment: vi.fn(async () => ({})) }))
vi.mock('@/lib/payments/capture', async importOriginal => ({ ...(await importOriginal<any>()), commitDraftFromCapture: vi.fn() }))
vi.mock('@/lib/payments/paypal/client', async importOriginal => ({ ...(await importOriginal<any>()), capturePaypalOrder: vi.fn(), getPaypalOrder: vi.fn() }))

import { settlePaypalOrder, commitPaypalCapture, captureRequestId } from '@/lib/payments/paypal/capture'
import { commitDraftFromCapture } from '@/lib/payments/capture'
import { PaypalError, capturePaypalOrder, getPaypalOrder } from '@/lib/payments/paypal/client'
import { recordCapturedPayment } from '@/lib/payments/route-settlement'
import { queryOne } from '@/lib/shared/db'

const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' as const }, webhookId: 'WH-1', mode: 'sandbox' as const }
const store = { tenantId: 't1', slug: 'berlin' }
const capture = (status: string, value = '112.10', currency = 'EUR') => ({ id: 'CAP1', status, amount: { currency_code: currency, value } })
const order = (status: string, value?: string, currency?: string) => ({ id: 'PPO1', status: 'COMPLETED', purchase_units: [{ payments: { captures: [capture(status, value, currency)] } }] })

describe('taking a PayPal payment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(queryOne).mockResolvedValue({ committed: false })
  })

  it('the return page and the webhook racing make the order once, with one PayPal-Request-Id', async () => {
    vi.mocked(capturePaypalOrder)
      .mockResolvedValueOnce(order('COMPLETED') as any)
      .mockRejectedValueOnce(new PaypalError('already', 422, 'UNPROCESSABLE_ENTITY', 'ORDER_ALREADY_CAPTURED'))
    vi.mocked(getPaypalOrder).mockResolvedValue(order('COMPLETED') as any)
    // The intent claim elects one winner.
    let claimed = false
    vi.mocked(commitDraftFromCapture).mockImplementation(async () => {
      if (claimed) return { status: 'not_claimed' }
      claimed = true
      return { status: 'committed', order: { id: 'o1', order_number: 'N1', total_amount: '112.10' } }
    })
    const [a, b] = await Promise.all([settlePaypalOrder('PPO1', store, account), settlePaypalOrder('PPO1', store, account)])
    expect([a, b]).toEqual(expect.arrayContaining([{ kind: 'committed', orderId: 'o1' }, { kind: 'duplicate' }]))
    expect(vi.mocked(capturePaypalOrder).mock.calls.map(c => c[2])).toEqual([captureRequestId('PPO1'), captureRequestId('PPO1')])
    expect(vi.mocked(commitDraftFromCapture).mock.calls[0][1]).toEqual({ id: 'CAP1', amount: 11210, currency: 'EUR' })
    expect(vi.mocked(commitDraftFromCapture).mock.calls[0][3]).toMatchObject({ via: 'PayPal', ignoreDraftExpiry: true, gw: { gateway: 'paypal', method: 'paypal', label: 'PayPal' } })
  })

  it('a held capture makes no order until PayPal completes it', async () => {
    vi.mocked(capturePaypalOrder).mockResolvedValueOnce(order('PENDING') as any)
    expect(await settlePaypalOrder('PPO1', store, account)).toEqual({ kind: 'pending' })
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
  })

  it('money that already went back makes no order', async () => {
    vi.mocked(capturePaypalOrder).mockResolvedValueOnce(order('REFUNDED') as any)
    expect(await settlePaypalOrder('PPO1', store, account)).toEqual({ kind: 'ignored' })
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
  })

  it('a declined payment brings the shopper back with nothing made', async () => {
    vi.mocked(capturePaypalOrder).mockRejectedValueOnce(new PaypalError('declined', 422, 'UNPROCESSABLE_ENTITY', 'INSTRUMENT_DECLINED'))
    expect(await settlePaypalOrder('PPO1', store, account)).toEqual({ kind: 'declined' })
    vi.mocked(capturePaypalOrder).mockResolvedValueOnce(order('DECLINED') as any)
    expect(await settlePaypalOrder('PPO1', store, account)).toEqual({ kind: 'declined' })
    expect(commitDraftFromCapture).not.toHaveBeenCalled()
  })

  it('a wrong amount or currency goes to staff, and nothing is booked as paid', async () => {
    vi.mocked(commitDraftFromCapture).mockResolvedValue({ status: 'needs_action', reason: 'Payment amount mismatch' })
    expect(await commitPaypalCapture('PPO1', capture('COMPLETED', '1.00') as any, store, account)).toEqual({ kind: 'needs_action' })
    expect(vi.mocked(commitDraftFromCapture).mock.calls[0][1]).toEqual({ id: 'CAP1', amount: 100, currency: 'EUR' })
    expect(await commitPaypalCapture('PPO1', capture('COMPLETED', '112.10', 'USD') as any, store, account)).toEqual({ kind: 'needs_action' })
    expect(vi.mocked(commitDraftFromCapture).mock.calls[1][1]).toMatchObject({ currency: 'USD' })
    expect(recordCapturedPayment).not.toHaveBeenCalled()
  })

  it('reads forint and yen back into the store\'s units', async () => {
    vi.mocked(commitDraftFromCapture).mockResolvedValue({ status: 'not_claimed' })
    await commitPaypalCapture('PPO1', capture('COMPLETED', '1000', 'HUF') as any, store, account)
    await commitPaypalCapture('PPO1', capture('COMPLETED', '1000', 'JPY') as any, store, account)
    expect(vi.mocked(commitDraftFromCapture).mock.calls.map(c => c[1].amount)).toEqual([100000, 1000])
  })

  it('leaves alone an order this store never opened, and one already made', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await settlePaypalOrder('OTHER', store, account)).toEqual({ kind: 'ignored' })
    vi.mocked(queryOne).mockResolvedValueOnce({ committed: true })
    expect(await settlePaypalOrder('PPO1', store, account)).toEqual({ kind: 'duplicate' })
    expect(capturePaypalOrder).not.toHaveBeenCalled()
  })

  it('books the money on the store\'s own account once the order is made', async () => {
    vi.mocked(commitDraftFromCapture).mockResolvedValue({ status: 'committed', order: { id: 'o1', order_number: 'N1', total_amount: '112.10' } })
    await commitPaypalCapture('PPO1', capture('COMPLETED') as any, store, account)
    const gw = vi.mocked(commitDraftFromCapture).mock.calls[0][3]!.gw!
    await gw.book!({ store, paymentId: 'p1', totalAmountInr: 112.1, orderId: 'o1', orderRef: 'N1' })
    expect(recordCapturedPayment).toHaveBeenCalledWith(expect.objectContaining({ collectedOn: 'own', gateway: 'paypal_own', currency: 'EUR' }))
  })
})
