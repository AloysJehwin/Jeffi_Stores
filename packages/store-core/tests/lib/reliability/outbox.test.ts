// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

const queryOne = vi.fn<(...a: any[]) => any>()
const queryMany = vi.fn<(...a: any[]) => any>(async () => [])
vi.mock('@/lib/shared/db', () => ({ queryOne: (s: string, p?: any[]) => queryOne(s, p), queryMany: (s: string, p?: any[]) => queryMany(s, p) }))
const { sendOrderConfirmationEmail, sendPaymentStatusUpdate } = vi.hoisted(() => ({
  sendOrderConfirmationEmail: vi.fn(async () => ({ success: true }) as { success: boolean }),
  sendPaymentStatusUpdate: vi.fn(async (..._mail: unknown[]) => ({ success: true })),
}))
vi.mock('@/lib/email', () => ({ sendOrderConfirmationEmail, sendPaymentStatusUpdate }))

import { backoffMs } from '@/lib/reliability/backoff'
import { drainOutbox, enqueueOutbox, OUTBOX_MAX_ATTEMPTS } from '@/lib/reliability/outbox'
import { orderEffectEvents, orderEffectHandlers } from '@/lib/reliability/order-effects'

const one = { topic: 't', dedupeKey: 'k', payload: { a: 1 } }

describe('backoffMs', () => {
  it('doubles up to the cap, with jitter', () => {
    const mid = () => 0.5
    expect([1, 3, 10].map(n => backoffMs(n, 100, 1000, mid))).toEqual([100, 400, 1000])
    expect(backoffMs(1, 100, 1000, () => 0)).toBe(80)
  })
})

describe('enqueueOutbox', () => {
  it('inserts behind a savepoint', async () => {
    const query = vi.fn(async () => ({}))
    expect(await enqueueOutbox({ query } as any, [one])).toBe(true)
    expect((query.mock.calls as any[]).map(c => c[0].split(' ')[0])).toEqual(['SAVEPOINT', 'INSERT', 'RELEASE'])
  })

  it('leaves the transaction usable when it cannot write', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.startsWith('INSERT')) throw new Error('no table')
      return {}
    })
    expect(await enqueueOutbox({ query } as any, [one])).toBe(false)
    expect(query).toHaveBeenLastCalledWith('ROLLBACK TO SAVEPOINT outbox')
  })
})

describe('drainOutbox', () => {
  const run = async (attempts: number, handler: () => Promise<void>) => {
    const q = vi.fn(async (sql: string, _p?: unknown[]) => ({ rows: sql.includes('SKIP LOCKED') ? [{ id: '1', topic: 't', payload: {}, attempts, created_at: new Date() }] : [] }))
    const result = await drainOutbox(q, { t: handler })
    return { result, settled: q.mock.calls[1][1]![2] }
  }
  const boom = async () => Promise.reject(new Error('boom'))

  it('marks a handled row done', async () => {
    expect(await run(1, async () => {})).toEqual({ result: { claimed: 1, done: 1 }, settled: 'done' })
  })

  it('retries a failure, then dead-letters it', async () => {
    expect((await run(1, boom)).settled).toBe('pending')
    expect((await run(OUTBOX_MAX_ATTEMPTS, boom)).settled).toBe('dead')
  })

  it('gives up on a row that keeps being abandoned without running it', async () => {
    const handler = vi.fn(async () => {})
    expect((await run(OUTBOX_MAX_ATTEMPTS + 1, handler)).settled).toBe('dead')
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('order effects', () => {
  it('writes one keyed row per effect', () => {
    const events = orderEffectEvents({ orderId: 'o1', ref: 'pay_1', userId: 'u1', mails: 'paid', attribution: true, advance: true, chat: true, settle: null })
    expect(events.map(e => e.topic)).toEqual(['order.mail.confirmation', 'order.mail.admin', 'order.mail.payment', 'order.attribution', 'order.advance', 'order.chat'])
    expect(events[0].dedupeKey).toBe('order:o1:pay_1:mail.confirmation')
  })

  it('books only a store sale; the mails need no account, the rest does', () => {
    const settle = { store: { tenantId: 't1' }, paymentId: 'p', totalAmountInr: 10, orderId: 'o1', orderRef: 'R1' }
    expect(orderEffectEvents({ orderId: 'o1', ref: 'p', mails: 'paid', attribution: true, settle }).map(e => e.topic)).toEqual(['order.mail.confirmation', 'order.mail.admin', 'order.mail.payment', 'order.settle'])
    expect(orderEffectEvents({ orderId: 'o1', ref: 'p', settle: { ...settle, store: null } })).toEqual([])
  })

  const confirmation = () => orderEffectHandlers['order.mail.confirmation']({ orderId: 'o1', userId: 'u1' }, { id: '1', attempts: 1, createdAt: new Date() })

  it('does not send a mail that already went out', async () => {
    queryOne.mockResolvedValueOnce({ '?column?': 1 })
    await confirmation()
    expect(sendOrderConfirmationEmail).not.toHaveBeenCalled()
  })

  it('writes to the address on an order without an account, to nobody without one, and never to a marketplace buyer', async () => {
    const paid = async (order: object) => {
      queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'o1', order_number: 'R1', total_amount: '10', ...order })
      await orderEffectHandlers['order.mail.payment']({ orderId: 'o1' }, { id: '1', attempts: 1, createdAt: new Date() })
    }
    await paid({ source: 'offline', customer_name: 'Lena', customer_email: 'l@example.com' })
    await paid({ source: 'offline', customer_name: 'Lena', customer_email: null })
    await paid({ source: 'amazon', customer_name: 'Lena', customer_email: 'l@example.com' })
    expect(sendPaymentStatusUpdate.mock.calls).toEqual([['l@example.com', 'Lena', 'R1', 'o1', 'paid', 10]])
  })

  it('sends it otherwise, and throws so a failed send is retried', async () => {
    queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ email: 'a@example.com' }).mockResolvedValueOnce({ id: 'o1' })
    sendOrderConfirmationEmail.mockResolvedValueOnce({ success: false })
    await expect(confirmation()).rejects.toThrow('order_confirmation')
    expect(sendOrderConfirmationEmail).toHaveBeenCalledTimes(1)
  })
})
