import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), postMessage: vi.fn(), takeChat: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: m.send }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: m.takeChat }))

import { shareSchema, shareText, shareToChat } from '@/lib/whatsapp/share'
import { InboxError } from '@/lib/support/inbox/errors'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', wa_audience: 'customer', contact_phone: '+919810000000', wa_window_expires_at: open(), ...over }) as any
const loc = { type: 'location' as const, lat: 12.97, lng: 77.59, name: 'Shop', address: 'MG Road' }
const contacts = { type: 'contacts' as const, contacts: [{ name: 'Asha Rao', phones: ['+919811111111', '+919822222222'] }] }

beforeEach(() => {
  vi.resetAllMocks()
  m.send.mockResolvedValue('wamid.S1')
  m.takeChat.mockImplementation(async (s: any) => s)
  m.postMessage.mockImplementation(async (i: any) => ({ id: 'm1', text: i.text }))
})

describe('shareSchema', () => {
  it('bounds the coordinates and the card counts', () => {
    expect(shareSchema.safeParse(loc).success).toBe(true)
    expect(shareSchema.safeParse({ ...loc, lat: 91 }).success).toBe(false)
    expect(shareSchema.safeParse({ ...loc, lng: -181 }).success).toBe(false)
    expect(shareSchema.safeParse(contacts).success).toBe(true)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: [] }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: Array.from({ length: 6 }, () => contacts.contacts[0]) }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: [{ name: '', phones: ['+91981'.padEnd(12, '1')] }] }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: [{ name: 'A', phones: [] }] }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: [{ name: 'A', phones: ['call me'] }] }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'contacts', contacts: [{ name: 'A', phones: Array(6).fill('+919811111111') }] }).success).toBe(false)
    expect(shareSchema.safeParse({ type: 'other' }).success).toBe(false)
  })
})

describe('shareText', () => {
  it('summarises a pin with a maps link and cards with names and numbers', () => {
    expect(shareText(loc)).toBe('Location: Shop https://maps.google.com/?q=12.97,77.59')
    expect(shareText({ type: 'location', lat: 1, lng: 2 })).toBe('Location: https://maps.google.com/?q=1,2')
    expect(shareText(contacts)).toBe('Contact: Asha Rao +919811111111, +919822222222')
  })
})

describe('shareToChat', () => {
  it('sends a location through sendWhatsAppDirect and records it as delivered', async () => {
    const msg = await shareToChat(session(), loc, agent)
    const arg = m.send.mock.calls[0][0]
    expect(arg).toMatchObject({ phone: '+919810000000', kind: 'support_reply', audience: 'customer' })
    expect(arg.cloud).toEqual({ type: 'location', location: { latitude: 12.97, longitude: 77.59, name: 'Shop', address: 'MG Road' } })
    expect(arg.cloud).not.toHaveProperty('to')
    expect(arg.cloud).not.toHaveProperty('messaging_product')
    expect(m.takeChat).toHaveBeenCalled()
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      sender: 'admin',
      adminId: 'a1',
      provider: 'meta',
      providerSid: 'wamid.S1',
      inbound: true,
      payloads: [{ type: 'location', lat: 12.97, lng: 77.59, name: 'Shop', address: 'MG Road' }],
    }))
    expect(msg).toMatchObject({ id: 'm1' })
  })

  it('sends contact cards', async () => {
    await shareToChat(session({ wa_audience: 'ecom' }), contacts, agent)
    const arg = m.send.mock.calls[0][0]
    expect(arg.audience).toBe('ecom')
    expect(arg.cloud.type).toBe('contacts')
    expect(arg.cloud.contacts[0].name.formatted_name).toBe('Asha Rao')
    expect(arg.cloud.contacts[0].phones).toHaveLength(2)
    expect(m.postMessage.mock.calls[0][0].payloads).toEqual([contacts])
  })

  it('409 when the window is closed, nothing is sent', async () => {
    await expect(shareToChat(session({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }), loc, agent)).rejects.toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.send).not.toHaveBeenCalled()
  })

  it('502 when it was not sent (switch off, no provider)', async () => {
    m.send.mockResolvedValue(null)
    await expect(shareToChat(session(), loc, agent)).rejects.toMatchObject({ status: 502, message: 'Could not send on WhatsApp' })
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('400 for non-meta chats and chats without a number', async () => {
    await expect(shareToChat(session({ wa_provider: 'aws' }), loc, agent)).rejects.toBeInstanceOf(InboxError)
    await expect(shareToChat(session({ contact_phone: null }), loc, agent)).rejects.toMatchObject({ status: 400 })
  })
})
