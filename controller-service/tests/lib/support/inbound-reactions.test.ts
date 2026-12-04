import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), setReactions: vi.fn(), idBySid: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: m.queryOne }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ currentBrandNameAsync: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendFreeTextWhatsApp: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({ downloadMedia: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(), updateSenderMeta: vi.fn(), PLATFORM_TENANT_ID: '0' }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn(async () => 'platform') }))
vi.mock('@/lib/drive/files', () => ({ storeFile: vi.fn() }))
vi.mock('@/lib/drive/folders', () => ({ supportFolder: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ closeSession: vi.fn(), createSession: vi.fn(), openContactSession: vi.fn(), openSessionFor: vi.fn(), updateSession: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ postMessage: vi.fn(), setReactions: m.setReactions, messageIdByProviderSid: m.idBySid }))
vi.mock('@/lib/whatsapp/chats', () => ({ updateWaChat: vi.fn() }))
vi.mock('@/lib/support/translate', () => ({ settleCustomerLang: vi.fn() }))

import { cloudMessagePayloads, handleWhatsAppReaction } from '@controller/lib/support/inbound'

beforeEach(() => vi.resetAllMocks())

describe('cloudMessagePayloads', () => {
  it('a location becomes a LocationPayload', () => {
    expect(cloudMessagePayloads({ id: 'w', from: '1', timestamp: '1', type: 'location', location: { latitude: 12.9, longitude: 77.6, name: 'Shop', address: 'MG Road' } })).toEqual([
      { type: 'location', lat: 12.9, lng: 77.6, name: 'Shop', address: 'MG Road' },
    ])
  })
  it('shared contacts become a ContactsPayload', () => {
    expect(cloudMessagePayloads({ id: 'w', from: '1', timestamp: '1', type: 'contacts', contacts: [{ name: { formatted_name: 'Ravi' }, phones: [{ phone: '+91 98765 43210' }, { wa_id: '919811122233' }] }] })).toEqual([
      { type: 'contacts', contacts: [{ name: 'Ravi', phones: ['+91 98765 43210', '919811122233'] }] },
    ])
  })
  it('plain messages have none', () => {
    expect(cloudMessagePayloads({ id: 'w', from: '1', timestamp: '1', type: 'text', text: { body: 'hi' } })).toEqual([])
  })
})

describe('handleWhatsAppReaction', () => {
  it('sets the side on the message with that provider id', async () => {
    m.idBySid.mockResolvedValue({ id: 'msg-1', sessionId: 's' })
    m.setReactions.mockResolvedValue({ sessionId: 's', reactions: {} })
    expect(await handleWhatsAppReaction({ targetSid: 'wamid.t', emoji: '\u{1F44D}', side: 'customer' })).toBe(true)
    expect(m.idBySid).toHaveBeenCalledWith('wamid.t')
    expect(m.setReactions).toHaveBeenCalledWith('msg-1', 'customer', '\u{1F44D}')
  })
  it('a removed reaction (no emoji) clears it; an unknown target is ignored', async () => {
    m.idBySid.mockResolvedValue({ id: 'msg-1', sessionId: 's' })
    m.setReactions.mockResolvedValue({ sessionId: 's', reactions: {} })
    await handleWhatsAppReaction({ targetSid: 'wamid.t', emoji: undefined, side: 'business' })
    expect(m.setReactions).toHaveBeenCalledWith('msg-1', 'business', '')
    m.idBySid.mockResolvedValue(null)
    expect(await handleWhatsAppReaction({ targetSid: 'wamid.x', emoji: 'x', side: 'customer' })).toBe(false)
    expect(await handleWhatsAppReaction({ targetSid: null, emoji: 'x', side: 'customer' })).toBe(false)
  })
})
