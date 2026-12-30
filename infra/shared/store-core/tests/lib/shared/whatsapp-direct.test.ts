import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ enabled: true, provider: {} as any, log: vi.fn(), gate: vi.fn(), debit: vi.fn() }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: m.log }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => '' }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlByNumber: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ whatsappEnabled: m.enabled }) }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: async () => m.provider }))
vi.mock('@/lib/shared/messaging/billing', () => ({ messagingGateAllows: m.gate, debitMessageEstimate: m.debit }))
vi.mock('@/lib/shared/messaging/pricing', () => ({ estimateFor: () => 0 }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/replies/scope', () => ({ currentReplyScope: () => null }))

import { sendWhatsAppDirect, sendWhatsAppTyping } from '@/lib/shared/whatsapp'

const loc = { type: 'location', location: { latitude: 1, longitude: 2 } }

beforeEach(() => {
  vi.clearAllMocks()
  m.enabled = true
  m.gate.mockResolvedValue(true)
  m.provider = { name: 'meta', configured: true, from: '+91', sendRaw: vi.fn(async () => 'wamid.raw'), markRead: vi.fn(async () => {}) }
})

describe('sendWhatsAppDirect cloud', () => {
  it('sends the raw body, debits and logs [type]', async () => {
    expect(await sendWhatsAppDirect({ phone: '9876543210', cloud: loc })).toBe('wamid.raw')
    expect(m.provider.sendRaw).toHaveBeenCalledWith('+919876543210', loc)
    expect(m.debit).toHaveBeenCalled()
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ body: '[location]', status: 'sent' }))
  })

  it('is gated off when the WhatsApp switch is off or the wallet gate refuses', async () => {
    m.enabled = false
    expect(await sendWhatsAppDirect({ phone: '9876543210', cloud: loc })).toBeNull()
    m.enabled = true
    m.gate.mockResolvedValue(false)
    expect(await sendWhatsAppDirect({ phone: '9876543210', cloud: loc })).toBeNull()
    expect(m.provider.sendRaw).not.toHaveBeenCalled()
  })

  it('logs failed and returns null when the provider has no sendRaw', async () => {
    delete m.provider.sendRaw
    expect(await sendWhatsAppDirect({ phone: '9876543210', cloud: loc })).toBeNull()
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ body: '[location]', status: 'failed' }))
  })
})

describe('sendWhatsAppTyping', () => {
  it('marks read with typing and reports true', async () => {
    expect(await sendWhatsAppTyping('wamid.in')).toBe(true)
    expect(m.provider.markRead).toHaveBeenCalledWith('wamid.in', { typing: true })
  })
  it('is false with the switch off, an unconfigured provider, or a throw', async () => {
    m.enabled = false
    expect(await sendWhatsAppTyping('wamid.in')).toBe(false)
    m.enabled = true
    m.provider.configured = false
    expect(await sendWhatsAppTyping('wamid.in')).toBe(false)
    m.provider.configured = true
    m.provider.markRead.mockRejectedValue(new Error('x'))
    expect(await sendWhatsAppTyping('wamid.in')).toBe(false)
  })
})
