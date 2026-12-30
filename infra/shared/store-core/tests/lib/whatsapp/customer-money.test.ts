import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryMany: vi.fn(),
  credit: vi.fn(),
  link: vi.fn(),
  account: vi.fn(),
  settings: vi.fn(),
  insert: vi.fn(),
  refCode: vi.fn(),
  refLive: vi.fn(),
  postMessage: vi.fn(),
  takeChat: vi.fn(),
  caps: vi.fn(),
  findUser: vi.fn(),
  phone: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: vi.fn(), query: vi.fn(), withTransaction: (fn: any) => fn({}) }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://shop.example' }))
vi.mock('@/lib/payments/financial', () => ({ getCustomerCreditStatus: m.credit }))
vi.mock('@/lib/payments/payment-link', () => {
  class PaymentLinkError extends Error {}
  return { PaymentLinkError, createOrderPaymentLink: m.link }
})
vi.mock('@/lib/loyalty/queries', () => ({ getLoyaltyAccount: m.account }))
vi.mock('@/lib/loyalty/settings', () => ({ getLoyaltySettings: m.settings }))
vi.mock('@/lib/loyalty/coupons', () => ({ insertUserCoupon: m.insert }))
vi.mock('@/lib/referrals/codes', () => ({ getOrCreateReferralCode: m.refCode }))
vi.mock('@/lib/referrals/settings', () => ({ isReferralLive: m.refLive }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: m.takeChat }))
vi.mock('@/lib/support/inbox/context', () => ({ findUserByPhone: m.findUser, inboxCapabilities: m.caps }))
vi.mock('@/lib/support/inbox/common', () => ({
  chatPhone: async () => '+919800000001',
  inr: (n: number) => `₹${n}`,
  isWhatsAppChat: (s: any) => s.channel === 'whatsapp',
  windowOf: (s: any) => ({ open: !!s.wa_window_expires_at && new Date(s.wa_window_expires_at).getTime() > Date.now(), expiresAt: s.wa_window_expires_at }),
}))

import { PaymentLinkError } from '@/lib/payments/payment-link'
import { chatCustomerId, couponText, createAndSendCoupon, getChatDues, getChatRewards, sendStatement, statementText, validateCoupon } from '@/lib/whatsapp/customer-money'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', user_id: 'u1', wa_window_expires_at: open(), ...over }) as any
const ROWS = [
  { id: 'o1', order_number: '1001', at: '2026-01-02T00:00:00Z', total: 1500, paid: 1000, days: 20 },
  { id: 'o2', order_number: '1002', at: '2025-09-01T00:00:00Z', total: 300, paid: 0, days: 90 },
  { id: 'o3', order_number: '1003', at: '2026-01-03T00:00:00Z', total: 200, paid: 200, days: 5 },
]
const CPN = { discountType: 'percentage' as const, value: 10, minOrder: 0, validDays: 30 }

beforeEach(() => {
  vi.resetAllMocks()
  m.takeChat.mockImplementation(async (s: any) => s)
  m.postMessage.mockResolvedValue({ id: 'm1' })
  m.caps.mockResolvedValue({ paymentLink: true })
  m.queryMany.mockResolvedValue(ROWS)
  m.credit.mockResolvedValue({ credit_limit: 5000, outstanding: 800, available: 4200, is_over_limit: false })
  m.link.mockImplementation(async (id: string) => ({ paymentLinkUrl: `https://pay/${id}` }))
  m.insert.mockResolvedValue({ id: 'c1', code: 'OFFER-ABCD' })
})

describe('chatCustomerId', () => {
  it('is the chat account, else the account on the WhatsApp number', async () => {
    expect(await chatCustomerId(session())).toBe('u1')
    m.findUser.mockResolvedValue('u9')
    expect(await chatCustomerId(session({ user_id: null }))).toBe('u9')
    expect(m.findUser).toHaveBeenCalledWith('9800000001')
  })
})

describe('getChatDues', () => {
  it('has no orders and no credit without a customer', async () => {
    m.findUser.mockResolvedValue(null)
    expect(await getChatDues(session({ user_id: null }))).toEqual({ customerId: null, orders: [], totalDue: 0, credit: null, paymentLinks: true })
    expect(m.queryMany).not.toHaveBeenCalled()
  })

  it('lists unpaid orders net of payments with age and the receivables overdue rule, and the credit used', async () => {
    const d = await getChatDues(session())
    expect(d.orders.map(o => [o.number, o.due, o.bucket, o.overdue])).toEqual([['1001', 500, 'd0_30', false], ['1002', 300, 'd60_plus', true]])
    expect(d.totalDue).toBe(800)
    expect(d.credit).toEqual({ limit: 5000, used: 800, available: 4200, overLimit: false })
    expect(m.queryMany.mock.calls[0][0]).toContain("o.payment_status IN ('unpaid','partial')")
  })

  it('hides the credit when the customer has no limit', async () => {
    m.credit.mockResolvedValue({ credit_limit: 0, outstanding: 800, available: 0, is_over_limit: false })
    expect((await getChatDues(session())).credit).toBeNull()
  })
})

describe('sendStatement', () => {
  it('posts ONE message with each order and its payment link', async () => {
    const r = await sendStatement(session(), agent)
    expect(r).toMatchObject({ orders: 2, totalDue: 800 })
    expect(m.postMessage).toHaveBeenCalledTimes(1)
    const text = m.postMessage.mock.calls[0][0].text as string
    expect(text).toContain('#1001')
    expect(text).toContain('Pay: https://pay/o1')
    expect(text).toContain('Pay: https://pay/o2')
    expect(text).not.toMatch(/jeffi/i)
  })

  it('goes without links when online payments are off, or a link cannot be made for an order', async () => {
    m.caps.mockResolvedValue({ paymentLink: false })
    await sendStatement(session(), agent)
    expect(m.link).not.toHaveBeenCalled()
    expect(m.postMessage.mock.calls[0][0].text).not.toContain('Pay:')
    m.caps.mockResolvedValue({ paymentLink: true })
    m.link.mockRejectedValueOnce(new PaymentLinkError('nope')).mockImplementation(async (id: string) => ({ paymentLinkUrl: `https://pay/${id}` }))
    await sendStatement(session(), agent)
    const text = m.postMessage.mock.calls[1][0].text as string
    expect(text).not.toContain('https://pay/o1')
    expect(text).toContain('https://pay/o2')
    m.link.mockRejectedValueOnce(new Error('network'))
    await expect(sendStatement(session(), agent)).rejects.toMatchObject({ status: 502 })
  })

  it('window closed is 409 window_closed; no customer or nothing due is a 409', async () => {
    await expect(sendStatement(session({ wa_window_expires_at: null }), agent)).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    m.findUser.mockResolvedValue(null)
    await expect(sendStatement(session({ user_id: null }), agent)).rejects.toMatchObject({ status: 409 })
    m.queryMany.mockResolvedValue([])
    await expect(sendStatement(session(), agent)).rejects.toMatchObject({ status: 409 })
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('statementText lists the total up front', () => {
    expect(statementText([{ id: 'o1', number: '9', date: '2026-01-02T00:00:00Z', total: 100, due: 40, ageDays: 3, bucket: 'd0_30', overdue: false }], new Map(), 40)).toMatch(/^Statement of your pending orders \(₹40 due\):\n\n#9 · .* · due ₹40 of ₹100$/)
  })
})

describe('coupons', () => {
  it('validates like the admin agent: percent up to 100, fixed up to 10,00,000, 1..365 days', () => {
    expect(() => validateCoupon({ ...CPN, value: 0 })).toThrow()
    expect(() => validateCoupon({ ...CPN, value: 101 })).toThrow(/100/)
    expect(() => validateCoupon({ ...CPN, discountType: 'fixed', value: 1_000_001 })).toThrow()
    expect(() => validateCoupon({ ...CPN, minOrder: -1 })).toThrow()
    expect(validateCoupon({ ...CPN, validDays: 999 }).validDays).toBe(365)
    expect(validateCoupon({ ...CPN, validDays: 0 }).validDays).toBe(30)
  })

  it('couponText names the code, the offer, the minimum and the date', () => {
    expect(couponText('OFFER-1', { ...CPN, minOrder: 500 }, new Date('2026-12-10T10:00:00Z'))).toBe("Here's a code for you: OFFER-1 — 10% off on orders above ₹500, valid till 10 Dec 2026. It works once, only for you.")
    expect(couponText('OFFER-1', { ...CPN, discountType: 'fixed', value: 200 }, new Date('2026-12-10T10:00:00Z'))).toContain('₹200 off,')
  })

  it('creates a single-use personal coupon for the customer and posts the code', async () => {
    const r = await createAndSendCoupon(session(), { ...CPN, minOrder: 300 }, agent)
    expect(r.code).toBe('OFFER-ABCD')
    expect(m.insert).toHaveBeenCalledWith({}, expect.objectContaining({ prefix: 'OFFER', discountType: 'percentage', value: 10, minPurchase: 300, maxDiscount: null, userId: 'u1', campaign: 'manual_offer' }))
    expect(m.postMessage.mock.calls[0][0].text).toContain('OFFER-ABCD')
  })

  it('creates nothing when the window is closed, there is no customer, or the numbers are bad', async () => {
    await expect(createAndSendCoupon(session({ wa_window_expires_at: null }), CPN, agent)).rejects.toMatchObject({ code: 'window_closed' })
    m.findUser.mockResolvedValue(null)
    await expect(createAndSendCoupon(session({ user_id: null }), CPN, agent)).rejects.toMatchObject({ status: 409 })
    await expect(createAndSendCoupon(session(), { ...CPN, value: -5 }, agent)).rejects.toMatchObject({ status: 400 })
    expect(m.insert).not.toHaveBeenCalled()
    expect(m.postMessage).not.toHaveBeenCalled()
  })
})

describe('getChatRewards', () => {
  const on = { enabled: true, pointValue: 0.5, minRedeemPoints: 100 }
  it('is all null without a customer', async () => {
    m.findUser.mockResolvedValue(null)
    expect(await getChatRewards(session({ user_id: null }))).toEqual({ loyalty: null, referralUrl: null, gameUrl: null })
  })

  it('gives balance, referral link and the game link when each is on', async () => {
    m.settings.mockResolvedValue(on)
    m.refLive.mockResolvedValue(true)
    m.refCode.mockResolvedValue('ASHA-1')
    m.account.mockResolvedValue({ points: 240, tier: 'silver' })
    m.queryMany.mockResolvedValue([{ config: { gameKey: '11111111-1111-4111-8111-111111111111', prizes: [{ id: 'a', label: 'A', kind: 'fixed', value: 10 }, { id: 'b', label: 'B', kind: 'none' }] }, starts_at: null, ends_at: null }])
    expect(await getChatRewards(session())).toEqual({
      loyalty: { points: 240, tier: 'Silver', pointValue: 0.5, minRedeemPoints: 100 },
      referralUrl: 'https://shop.example/r/ASHA-1',
      gameUrl: 'https://shop.example',
    })
  })

  it('each is null when the feature is off', async () => {
    m.settings.mockResolvedValue({ ...on, enabled: false })
    m.refLive.mockResolvedValue(false)
    m.queryMany.mockResolvedValue([{ config: { gameKey: 'g1', prizes: [] }, starts_at: null, ends_at: null }])
    expect(await getChatRewards(session())).toEqual({ loyalty: null, referralUrl: null, gameUrl: null })
    expect(m.account).not.toHaveBeenCalled()
    expect(m.refCode).not.toHaveBeenCalled()
  })
})
