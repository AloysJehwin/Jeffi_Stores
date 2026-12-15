import { vi, describe, it, expect, beforeEach } from 'vitest'

const debitWallet = vi.hoisted(() => vi.fn())
const debitMessaging = vi.hoisted(() => vi.fn())
const walletCanPay = vi.hoisted(() => vi.fn())
const billingTenantId = vi.hoisted(() => vi.fn())
vi.mock('@/lib/payments/wallet', () => ({ debitWallet, debitMessaging, walletCanPay }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId }))

import { checkMessagingBalance, debitEmailCost, debitMessageCost, debitMessageEstimate, refundMessageEstimate } from '@/lib/shared/messaging/billing'

beforeEach(() => vi.clearAllMocks())

describe('checkMessagingBalance', () => {
  it('passes when balance covers the estimate', async () => {
    walletCanPay.mockResolvedValue({ ok: true })
    expect(await checkMessagingBalance({ tenantId: 't1', channel: 'sms', isMarketing: true })).toEqual({ ok: true })
  })

  it('blocks a MARKETING send when balance cannot cover the estimate', async () => {
    walletCanPay.mockResolvedValue({ ok: false }) // balance < ₹7 sms estimate
    const r = await checkMessagingBalance({ tenantId: 't1', channel: 'sms', isMarketing: true })
    expect(r.ok).toBe(false)
  })

  it('never blocks a TRANSACTIONAL send even on empty balance', async () => {
    walletCanPay.mockResolvedValue({ ok: false })
    expect(await checkMessagingBalance({ tenantId: 't1', channel: 'sms', isMarketing: false })).toEqual({ ok: true })
  })

  it('checks the flagship like any store (its wallet is unlimited, so walletCanPay passes)', async () => {
    walletCanPay.mockResolvedValue({ ok: true, unlimited: true })
    const nil = '00000000-0000-0000-0000-000000000000'
    expect(await checkMessagingBalance({ tenantId: nil, channel: 'whatsapp', isMarketing: true })).toEqual({ ok: true })
    expect(walletCanPay).toHaveBeenCalledWith(nil, expect.any(Number), 0)
  })

  it('fails OPEN for transactional and CLOSED for marketing when the wallet read throws', async () => {
    walletCanPay.mockRejectedValue(new Error('cp down'))
    expect((await checkMessagingBalance({ tenantId: 't1', channel: 'sms', isMarketing: false })).ok).toBe(true)
    expect((await checkMessagingBalance({ tenantId: 't1', channel: 'sms', isMarketing: true })).ok).toBe(false)
  })
})

describe('store sends are charged cost plus the 40% margin', () => {
  it('debits SMS and email at the margined price', async () => {
    billingTenantId.mockResolvedValue('t1')
    await debitMessageEstimate({ channel: 'sms', providerSid: 'SM9' })
    expect(debitMessaging).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', amountInr: 9.8, externalRef: 'msg:SM9' }))
    await debitEmailCost('ses-1')
    expect(debitWallet).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', amountInr: 0.07, externalRef: 'mail:ses-1' }))
  })

  it('charges a sent email even below the floor, so a short wallet never sends free', async () => {
    billingTenantId.mockResolvedValue('t1')
    await debitEmailCost('ses-2')
    expect(debitWallet).toHaveBeenCalledWith(expect.objectContaining({ externalRef: 'mail:ses-2', allowNegative: true }))
  })
})

describe('debitMessageCost', () => {
  it('trues up to the exact price on a sid-keyed external ref', async () => {
    debitMessaging.mockResolvedValue(undefined)
    await debitMessageCost({ tenantId: 't1', channel: 'sms', providerSid: 'SM1', priceInr: 7 })
    expect(debitMessaging).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't1', amountInr: 7, category: 'sms', externalRef: 'msg:SM1', trueUp: true })
    )
  })

  it('is a no-op for a non-positive price', async () => {
    await debitMessageCost({ tenantId: 't1', channel: 'sms', providerSid: 'SM1', priceInr: 0 })
    expect(debitMessaging).not.toHaveBeenCalled()
  })
})

describe('refundMessageEstimate', () => {
  it('trues up down to the SMS processing fee on failed', async () => {
    debitMessaging.mockResolvedValue(undefined)
    const r = await refundMessageEstimate({ tenantId: 't1', sid: 'SM1', channel: 'sms', status: 'failed' })
    expect(r).toEqual({ refundedInr: 9.3, keptInr: 0.5 }) // ₹9.80 charged (₹7 + 40%)
    expect(debitMessaging).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't1', amountInr: 0.5, category: 'sms', externalRef: 'msg:SM1', trueUp: true })
    )
  })

  it('trues up down to the WhatsApp processing fee on undelivered', async () => {
    debitMessaging.mockResolvedValue(undefined)
    const r = await refundMessageEstimate({ tenantId: 't1', sid: 'WA1', channel: 'whatsapp', status: 'undelivered' })
    expect(r).toEqual({ refundedInr: 1.2, keptInr: 0.2 }) // ₹1.40 charged
    expect(debitMessaging).toHaveBeenCalledWith(
      expect.objectContaining({ amountInr: 0.2, externalRef: 'msg:WA1', trueUp: true })
    )
  })

  it('fully refunds internal/platform tier (zero processing fee)', async () => {
    debitMessaging.mockResolvedValue(undefined)
    const r = await refundMessageEstimate({ tenantId: 't1', sid: 'SM2', channel: 'sms', status: 'failed', internal: true })
    expect(r).toEqual({ refundedInr: 9.8, keptInr: 0 })
    expect(debitMessaging).toHaveBeenCalledWith(expect.objectContaining({ amountInr: 0, trueUp: true }))
  })

  it('is a no-op for a non-terminal status', async () => {
    const r = await refundMessageEstimate({ tenantId: 't1', sid: 'SM1', channel: 'sms', status: 'delivered' })
    expect(r).toEqual({ refundedInr: 0, keptInr: 0 })
    expect(debitMessaging).not.toHaveBeenCalled()
  })

  it('resolves the billing tenant when none is given', async () => {
    debitMessaging.mockResolvedValue(undefined)
    billingTenantId.mockResolvedValue('t9')
    await refundMessageEstimate({ sid: 'SM1', channel: 'sms', status: 'failed' })
    expect(debitMessaging).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't9' }))
  })

  it('does nothing when the billing tenant cannot be resolved', async () => {
    billingTenantId.mockRejectedValue(new Error('no tenant'))
    const r = await refundMessageEstimate({ sid: 'SM1', channel: 'sms', status: 'failed' })
    expect(r).toEqual({ refundedInr: 0, keptInr: 0 })
    expect(debitMessaging).not.toHaveBeenCalled()
  })
})
