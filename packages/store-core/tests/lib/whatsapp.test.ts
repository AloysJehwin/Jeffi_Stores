import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/shared/messaging/billing', () => ({
  messagingGateAllows: vi.fn(async () => true),
  debitMessageEstimate: vi.fn(async () => {}),
  debitEmailCost: vi.fn(async () => {}),
}))

// twilio only backs the free-text (24h window) path now; templates go through messaging-service.
const messagesCreate = vi.hoisted(() => vi.fn())
vi.mock('twilio', () => ({
  default: vi.fn(() => ({ messages: { create: messagesCreate } })),
}))

vi.mock('@/lib/shared/message-log', () => ({
  logMessage: vi.fn(),
}))

const sendByTemplate = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate }))

vi.mock('@/lib/catalog/brand', () => ({
  storeBaseUrlAsync: vi.fn(async () => 'https://acme.jeffistores.in'),
}))

// Order links resolve to the exact order page on the customer's store.
vi.mock('@/lib/shared/customer-links', () => ({
  orderUrlByNumber: vi.fn(async (n: string) => (n === 'UNKNOWN' ? null : `https://acme.jeffistores.in/account/orders/id-${n}`)),
}))

import { logMessage } from '@/lib/shared/message-log'

const mockLog = vi.mocked(logMessage)
const sent = (i = 0) => sendByTemplate.mock.calls[i][0]

async function loadWa(env: Record<string, string | undefined> = {}) {
  vi.resetModules()
  const base: Record<string, string | undefined> = {
    TWILIO_ACCOUNT_SID: 'AC_test',
    TWILIO_AUTH_TOKEN: 'tok_test',
    TWILIO_WHATSAPP_FROM: '+18722179910',
    WHATSAPP_DISABLED: undefined,
  }
  const merged = { ...base, ...env }
  for (const [k, v] of Object.entries(merged)) {
    vi.stubEnv(k, v === undefined ? '' : v)
  }
  return import('@/lib/shared/whatsapp')
}

beforeEach(() => {
  vi.clearAllMocks()
  messagesCreate.mockResolvedValue({ sid: 'WA1' })
  sendByTemplate.mockResolvedValue({ id: 'm1', status: 'sent' })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('sendTemplate path', () => {
  it('sendOTPWhatsApp sends the otp/verify slug with numbered variables', async () => {
    const wa = await loadWa()
    const ok = await wa.sendOTPWhatsApp({ phone: '9876543210', otp: '123456' })
    expect(ok).toBe(true)
    expect(sendByTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'whatsapp', slug: 'otp/verify', to: '+919876543210', variables: { '1': '123456' } })
    )
    expect(messagesCreate).not.toHaveBeenCalled()
  })

  // message_logs.provider is varchar(16): a longer value loses the row.
  it('logs a messaging-service send with a provider that fits its column', async () => {
    const wa = await loadWa()
    await wa.sendOrderConfirmedWhatsApp({ phone: '9876543210', orderNumber: 'A1', total: 10 })
    const provider = mockLog.mock.calls[0][0].provider!
    expect(provider).toBe('messaging')
    expect(provider.length).toBeLessThanOrEqual(16)
  })

  it('sendOTPWhatsApp sends from the audience it is given', async () => {
    const wa = await loadWa()
    await wa.sendOTPWhatsApp({ phone: '9876543210', otp: '123456', audience: 'ecom' })
    expect(sent()).toMatchObject({ slug: 'otp/verify', audience: 'ecom' })
  })

  it('sendOrderConfirmedWhatsApp passes order + amount vars', async () => {
    const wa = await loadWa()
    const ok = await wa.sendOrderConfirmedWhatsApp({ phone: '9876543210', orderNumber: 'ORD1', total: 999 })
    expect(ok).toBe(true)
    expect(sent().slug).toBe('order/confirmed')
    expect(sent().variables['1']).toBe('ORD1')
    expect(sent().variables['2']).toContain('999')
  })

  it('sendOrderShippedWhatsApp fills courier + tracking defaults', async () => {
    const wa = await loadWa()
    await wa.sendOrderShippedWhatsApp({ phone: '9876543210', orderNumber: 'ORD2' })
    const vars = sent().variables
    expect(vars['1']).toBe('ORD2')
    expect(vars['2']).toBe('courier')
    // No AWB yet: the order's own page, not a made-up platform path.
    expect(vars['3']).toBe('https://acme.jeffistores.in/account/orders/id-ORD2')
  })

  it('sendOrderShippedWhatsApp keeps the AWB when there is one', async () => {
    const wa = await loadWa()
    await wa.sendOrderShippedWhatsApp({ phone: '9876543210', orderNumber: 'ORD3', trackingId: 'AWB123' })
    expect(sent().variables['3']).toBe('AWB123')
  })

  it('sendOrderDeliveredWhatsApp / Cancelled / OutForDelivery return true', async () => {
    const wa = await loadWa()
    expect(await wa.sendOrderDeliveredWhatsApp({ phone: '9876543210', orderNumber: 'A' })).toBe(true)
    expect(await wa.sendOrderCancelledWhatsApp({ phone: '9876543210', orderNumber: 'B' })).toBe(true)
    expect(await wa.sendOutForDeliveryWhatsApp({ phone: '9876543210', orderNumber: 'C' })).toBe(true)
    expect(sendByTemplate.mock.calls.map(c => c[0].slug)).toEqual(['order/delivered', 'order/cancelled', 'order/out-for-delivery'])
  })

  it('marketing + support senders return true', async () => {
    const wa = await loadWa()
    expect(await wa.sendPromoOfferWhatsApp({ phone: '9876543210', headline: 'Sale', code: 'X', discount: '10%' })).toBe(
      true
    )
    expect(await wa.sendNewArrivalsWhatsApp({ phone: '9876543210', items: 'bolts' })).toBe(true)
    expect(await wa.sendAbandonedCartWhatsApp({ phone: '9876543210', items: 'nuts' })).toBe(true)
    expect(await wa.sendBackInStockWhatsApp({ phone: '9876543210', product: 'washer' })).toBe(true)
    expect(await wa.sendFestiveGreetingWhatsApp({ phone: '9876543210', festival: 'Diwali', discount: '20%' })).toBe(
      true
    )
    expect(await wa.sendReorderReminderWhatsApp({ phone: '9876543210', product: 'screw' })).toBe(true)
    expect(await wa.sendSupportAckWhatsApp({ phone: '9876543210' })).toBe(true)
    expect(await wa.sendSupportTicketCreatedWhatsApp({ phone: '9876543210', ticket: 'T1' })).toBe(true)
    expect(await wa.sendSupportReplyWhatsApp({ phone: '9876543210', message: 'hi' })).toBe(true)
    expect(await wa.sendSupportResolvedWhatsApp({ phone: '9876543210', ticket: 'T1' })).toBe(true)
    expect(await wa.sendReturnInitiatedWhatsApp({ phone: '9876543210', orderNumber: 'O' })).toBe(true)
    expect(await wa.sendRefundProcessedWhatsApp({ phone: '9876543210', amount: '100', orderNumber: 'O' })).toBe(true)
    expect(await wa.sendFeedbackRequestWhatsApp({ phone: '9876543210', orderNumber: 'O', url: 'u' })).toBe(true)
    expect(sendByTemplate).toHaveBeenCalledTimes(13)
  })

  it('sendPaymentFailedWhatsApp sends the order/payment-failed slug', async () => {
    const wa = await loadWa()
    expect(await wa.sendPaymentFailedWhatsApp({ phone: '9876543210', orderNumber: 'O' })).toBe(true)
    expect(sent().slug).toBe('order/payment-failed')
    expect(sent().variables['1']).toBe('O')
  })

  it('returns false when messaging-service reports a failed send', async () => {
    sendByTemplate.mockResolvedValueOnce({ status: 'failed', error: 'meta reject' })
    const wa = await loadWa()
    expect(await wa.sendOTPWhatsApp({ phone: '9876543210', otp: '1' })).toBe(false)
  })
})

describe('sendFreeTextWhatsApp', () => {
  it('uses body not contentSid', async () => {
    const wa = await loadWa()
    const ok = await wa.sendFreeTextWhatsApp({ phone: '9876543210', body: 'hello there' })
    expect(ok).toBe(true)
    const arg = messagesCreate.mock.calls[0][0]
    expect(arg.body).toBe('hello there')
    expect(arg.contentSid).toBeUndefined()
    expect(arg.to).toBe('whatsapp:+919876543210')
    expect(arg.from).toBe('whatsapp:+18722179910')
    expect(mockLog).toHaveBeenCalledWith(
      expect.objectContaining({ channel: 'whatsapp', status: 'sent', providerSid: 'WA1', provider: 'twilio' })
    )
  })

  it("sends a number with its own code as it is, never with India's", async () => {
    const wa = await loadWa()
    expect(await wa.sendFreeTextWhatsApp({ phone: '+4915123456789', body: 'x' })).toBe(true)
    expect(messagesCreate.mock.calls[0][0].to).toBe('whatsapp:+4915123456789')
  })

  it('returns false for invalid phone', async () => {
    const wa = await loadWa()
    expect(await wa.sendFreeTextWhatsApp({ phone: 'bad', body: 'x' })).toBe(false)
  })

  it('logs failure when create rejects', async () => {
    messagesCreate.mockRejectedValueOnce(new Error('window closed'))
    const wa = await loadWa()
    expect(await wa.sendFreeTextWhatsApp({ phone: '9876543210', body: 'x', kind: 'support_reply' })).toBe(false)
    expect(mockLog).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', error: 'window closed' }))
  })
})

describe('sendTemplateByKey', () => {
  it('dispatches each known key and returns true', async () => {
    const wa = await loadWa()
    const cases: Array<[string, Record<string, string>]> = [
      ['promo_offer', { headline: 'h', code: 'c', discount: 'd' }],
      ['new_arrivals', { items: 'i' }],
      ['abandoned_cart', { items: 'i' }],
      ['back_in_stock', { product: 'p' }],
      ['festive_greeting', { festival: 'f', discount: 'd' }],
      ['reorder_reminder', { product: 'p' }],
      ['support_ticket_created', { ticket: 't' }],
      ['support_reply', { message: 'm' }],
      ['support_resolved', { ticket: 't' }],
      ['return_initiated', { orderNumber: 'o' }],
      ['refund_processed', { amount: 'a', orderNumber: 'o' }],
      ['feedback_request', { orderNumber: 'o', url: 'u' }],
    ]
    for (const [key, vars] of cases) {
      expect(await wa.sendTemplateByKey('9876543210', key, vars)).toBe(true)
    }
    expect(sendByTemplate).toHaveBeenCalledTimes(cases.length)
  })

  it('returns false for an unknown key', async () => {
    const wa = await loadWa()
    expect(await wa.sendTemplateByKey('9876543210', 'nope', {})).toBe(false)
    expect(sendByTemplate).not.toHaveBeenCalled()
  })
})

describe('WA_TEMPLATE_REGISTRY shape', () => {
  it('every entry has label, category and fields[]', async () => {
    const wa = await loadWa()
    for (const [, entry] of Object.entries(wa.WA_TEMPLATE_REGISTRY)) {
      expect(typeof entry.label).toBe('string')
      expect(['marketing', 'support']).toContain(entry.category)
      expect(Array.isArray(entry.fields)).toBe(true)
    }
  })
})

describe('guards', () => {
  it('short-circuits when WHATSAPP_DISABLED=true', async () => {
    const wa = await loadWa({ WHATSAPP_DISABLED: 'true' })
    expect(await wa.sendOTPWhatsApp({ phone: '9876543210', otp: '1' })).toBe(false)
    expect(await wa.sendFreeTextWhatsApp({ phone: '9876543210', body: 'x' })).toBe(false)
    expect(sendByTemplate).not.toHaveBeenCalled()
    expect(messagesCreate).not.toHaveBeenCalled()
  })

  it('free-text returns false when creds missing', async () => {
    const wa = await loadWa({ TWILIO_ACCOUNT_SID: undefined, TWILIO_AUTH_TOKEN: undefined })
    expect(await wa.sendFreeTextWhatsApp({ phone: '9876543210', body: 'x' })).toBe(false)
    expect(messagesCreate).not.toHaveBeenCalled()
  })
})
