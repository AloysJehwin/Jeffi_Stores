import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ create: vi.fn(), complete: vi.fn(), findUser: vi.fn(), chatPhone: vi.fn() }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: m.create, completeAutoTask: m.complete }))
vi.mock('@/lib/support/inbox/context', () => ({ findUserByPhone: m.findUser }))
vi.mock('@/lib/support/inbox/common', () => ({ chatPhone: m.chatPhone }))

import { followUpQuote, chaseQuotePayment } from '@/lib/whatsapp/quote-followups'

const chat = (over: Record<string, unknown> = {}) => ({ id: 's1', user_id: 'u1', contact_phone: '+919876543210', ...over }) as any

beforeEach(() => {
  vi.resetAllMocks()
  m.create.mockResolvedValue('t1')
  m.chatPhone.mockResolvedValue('+919876543210')
})

describe('followUpQuote', () => {
  it('creates followup_quote due in 2 days, keyed on the quotation and linked to the chat', async () => {
    expect(await followUpQuote(chat(), { quotationId: 'q1', number: 'QT-1' })).toBe('t1')
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', sourceKind: 'followup_quote', sourceRefId: 'q1', dueInDays: 2, description: expect.stringContaining('/admin/whatsapp?c=s1') }))
  })

  it('finds the account by phone when the chat has none, and creates nothing without one', async () => {
    m.findUser.mockResolvedValueOnce('u9')
    await followUpQuote(chat({ user_id: null }), { quotationId: 'q1', number: 'QT-1' })
    expect(m.findUser).toHaveBeenCalledWith('9876543210')
    expect(m.create.mock.calls[0][0].userId).toBe('u9')
    m.create.mockClear()
    m.findUser.mockResolvedValueOnce(null)
    expect(await followUpQuote(chat({ user_id: null }), { quotationId: 'q1', number: 'QT-1' })).toBeNull()
    expect(m.create).not.toHaveBeenCalled()
  })

  it('never throws', async () => {
    m.create.mockRejectedValue(new Error('db'))
    expect(await followUpQuote(chat(), { quotationId: 'q1', number: 'QT-1' })).toBeNull()
  })
})

describe('chaseQuotePayment', () => {
  it('closes the quote follow-up and creates chase_quote_payment for the unpaid order', async () => {
    await chaseQuotePayment(chat(), { orderId: 'o1', orderNumber: '1001', quotationId: 'q1' })
    expect(m.complete).toHaveBeenCalledWith('followup_quote', 'q1')
    expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ sourceKind: 'chase_quote_payment', sourceRefId: 'o1', dueInDays: 2, priority: 'high' }))
  })
})
