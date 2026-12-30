import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), sendWhatsAppTyping: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppTyping: m.sendWhatsAppTyping }))

import { sendTyping } from '@/lib/whatsapp/typing'

const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', wa_audience: 'ecom', wa_window_expires_at: open(), ...over }) as any

beforeEach(() => {
  vi.resetAllMocks()
  m.queryOne.mockResolvedValue({ provider_sid: 'wamid.ABC' })
  m.sendWhatsAppTyping.mockResolvedValue(true)
})

describe('sendTyping', () => {
  it('sends on the newest customer wamid from the store\'s linked number', async () => {
    expect(await sendTyping(session())).toBe(true)
    expect(m.sendWhatsAppTyping).toHaveBeenCalledWith('wamid.ABC', 'inbox')
    expect(m.queryOne.mock.calls[0][0]).toContain("provider_sid LIKE 'wamid.%'")
  })

  it('uses the linked number whatever the chat\'s audience', async () => {
    await sendTyping(session({ wa_audience: null }))
    expect(m.sendWhatsAppTyping).toHaveBeenCalledWith('wamid.ABC', 'inbox')
  })

  it('skips a closed window, a non-meta chat and a non-WhatsApp chat', async () => {
    expect(await sendTyping(session({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }))).toBe(false)
    expect(await sendTyping(session({ wa_window_expires_at: null }))).toBe(false)
    expect(await sendTyping(session({ wa_provider: 'twilio' }))).toBe(false)
    expect(await sendTyping(session({ channel: 'web' }))).toBe(false)
    expect(m.sendWhatsAppTyping).not.toHaveBeenCalled()
  })

  it('skips when there is no wamid to anchor on', async () => {
    m.queryOne.mockResolvedValue(null)
    expect(await sendTyping(session())).toBe(false)
    expect(m.sendWhatsAppTyping).not.toHaveBeenCalled()
  })

  it('never throws on a Meta error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    m.sendWhatsAppTyping.mockRejectedValue(new Error('boom'))
    expect(await sendTyping(session())).toBe(false)
  })

  it('reports false when the send says so', async () => {
    m.sendWhatsAppTyping.mockResolvedValue(false)
    expect(await sendTyping(session())).toBe(false)
  })
})
