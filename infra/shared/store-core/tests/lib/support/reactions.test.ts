import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(), getSessionRow: vi.fn(), getMessage: vi.fn(), setReactions: vi.fn(), getWhatsAppProvider: vi.fn(), sendReaction: vi.fn(), customerPhone: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: m.getWhatsAppProvider }))
vi.mock('@/lib/shared/whatsapp', () => ({ normalizeWhatsAppPhone: (p: string | null) => (p ? `+${p.replace(/\D/g, '')}` : null) }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: m.getSessionRow }))
vi.mock('@/lib/support/messages', () => ({ getMessage: m.getMessage, setReactions: m.setReactions }))
vi.mock('@/lib/support/whatsapp', () => ({ customerPhone: m.customerPhone }))

import { reactToMessage } from '@/lib/support/reactions'

const actor = { adminId: 'a1', name: 'Agent' }
const session = (over: any = {}) => ({ id: 's1', channel: 'whatsapp', contact_phone: '+919876543210', wa_audience: null, ...over })
const recent = () => new Date(Date.now() - 3600_000).toISOString()

beforeEach(() => {
  vi.resetAllMocks()
  m.getSessionRow.mockResolvedValue(session())
  m.customerPhone.mockResolvedValue('+919876543210')
  m.queryOne.mockResolvedValue({ provider_sid: 'wamid.in', created_at: recent() })
  m.sendReaction.mockResolvedValue(undefined)
  m.getWhatsAppProvider.mockResolvedValue({ configured: true, sendReaction: m.sendReaction })
  m.setReactions.mockResolvedValue({ sessionId: 's1', reactions: { business: '\u{1F44D}' } })
  m.getMessage.mockResolvedValue({ message: { id: 'm1', reactions: { business: '\u{1F44D}' } }, translations: {} })
})

describe('reactToMessage', () => {
  it('refuses a message with no provider id (409)', async () => {
    m.queryOne.mockResolvedValue({ provider_sid: null, created_at: recent() })
    await expect(reactToMessage('s1', 'm1', '\u{1F44D}', actor)).rejects.toMatchObject({ status: 409, message: "This message can't be reacted to" })
    expect(m.sendReaction).not.toHaveBeenCalled()
  })

  it('refuses a message older than 30 days (409)', async () => {
    m.queryOne.mockResolvedValue({ provider_sid: 'wamid.in', created_at: new Date(Date.now() - 31 * 24 * 3600_000).toISOString() })
    await expect(reactToMessage('s1', 'm1', '\u{1F44D}', actor)).rejects.toMatchObject({ status: 409 })
    expect(m.sendReaction).not.toHaveBeenCalled()
  })

  it('refuses a chat that is not WhatsApp, and a message not in the chat', async () => {
    m.getSessionRow.mockResolvedValue(session({ channel: 'web' }))
    await expect(reactToMessage('s1', 'm1', 'x', actor)).rejects.toMatchObject({ status: 409 })
    m.getSessionRow.mockResolvedValue(session())
    m.queryOne.mockResolvedValue(null)
    await expect(reactToMessage('s1', 'm1', 'x', actor)).rejects.toMatchObject({ status: 404 })
  })

  it('sends the reaction from the chat\'s number, stores the business side and returns the fresh message', async () => {
    const out = await reactToMessage('s1', 'm1', '\u{1F44D}', actor)
    expect(m.getWhatsAppProvider).toHaveBeenCalledWith('customer')
    expect(m.sendReaction).toHaveBeenCalledWith('+919876543210', 'wamid.in', '\u{1F44D}')
    expect(m.setReactions).toHaveBeenCalledWith('m1', 'business', '\u{1F44D}')
    expect(out).toMatchObject({ id: 'm1', reactions: { business: '\u{1F44D}' } })
  })

  it('does not store anything when WhatsApp rejects it', async () => {
    m.sendReaction.mockRejectedValue(new Error('Meta: bad'))
    await expect(reactToMessage('s1', 'm1', '\u{1F44D}', actor)).rejects.toMatchObject({ status: 502 })
    expect(m.setReactions).not.toHaveBeenCalled()
  })
})
