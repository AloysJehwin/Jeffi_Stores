import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(),
  getWhatsAppProvider: vi.fn(),
  createSession: vi.fn(),
  postMessage: vi.fn(),
  sendByTemplate: vi.fn(),
  listInboxTemplates: vi.fn(),
  findUserByPhone: vi.fn(),
  getTenantSender: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: m.getWhatsAppProvider }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: m.sendByTemplate }))
vi.mock('@/lib/shared/whatsapp', () => ({
  normalizeWhatsAppPhone: (p: string) => {
    const d = String(p).replace(/\D/g, '')
    return d.length === 10 ? `+91${d}` : d.length === 12 ? `+${d}` : null
  },
}))
vi.mock('@/lib/support/sessions', () => ({ createSession: m.createSession }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/inbox/templates', () => ({ listInboxTemplates: m.listInboxTemplates }))
vi.mock('@/lib/support/inbox/context', () => ({ findUserByPhone: m.findUserByPhone }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: m.getTenantSender }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))

import { findOrCreateWhatsAppChat, sendTemplateToChat, renderTemplate } from '@/lib/support/inbox/chat'

const tpl = { slug: 'chat/start', name: 'Start', body: 'Hi {{1}}, about {{2}}', variables: ['1', '2'], category: 'UTILITY', header: null, approved: true }
const wa: any = { id: 's1', channel: 'whatsapp', contact_phone: '+919876543210', wa_audience: 'customer', wa_provider: 'meta', user_id: null }

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
  m.getWhatsAppProvider.mockResolvedValue({ name: 'meta', configured: true })
  m.listInboxTemplates.mockResolvedValue({ provider: 'meta', templates: [tpl] })
  m.findUserByPhone.mockResolvedValue(null)
  m.getTenantSender.mockResolvedValue({ provider: 'meta' })
})

describe('findOrCreateWhatsAppChat', () => {
  it('rejects a phone that is not a number', async () => {
    await expect(findOrCreateWhatsAppChat({ phone: '12' })).rejects.toMatchObject({ status: 422 })
    expect(m.createSession).not.toHaveBeenCalled()
  })

  it('needs WhatsApp set up for the store', async () => {
    m.getWhatsAppProvider.mockResolvedValue({ name: 'twilio', configured: false })
    await expect(findOrCreateWhatsAppChat({ phone: '9876543210' })).rejects.toMatchObject({ status: 409 })
  })

  it('opens chats on the linked number when the store has one, else on its customer number', async () => {
    m.queryOne.mockResolvedValue(wa)
    await findOrCreateWhatsAppChat({ phone: '9876543210' })
    expect(m.getWhatsAppProvider).toHaveBeenLastCalledWith('inbox')
    expect(m.queryOne.mock.calls[0][1]).toEqual([null, '9876543210', true])
    m.getTenantSender.mockResolvedValue(null)
    await findOrCreateWhatsAppChat({ phone: '9876543210' })
    expect(m.getWhatsAppProvider).toHaveBeenLastCalledWith('customer')
    expect(m.queryOne.mock.calls[1][1]).toEqual([null, '9876543210', false])
    await findOrCreateWhatsAppChat({ phone: '9876543210', via: 'inbox' })
    expect(m.getWhatsAppProvider).toHaveBeenLastCalledWith('inbox')
  })

  it('reuses the open chat for the number', async () => {
    m.queryOne.mockResolvedValue(wa)
    expect(await findOrCreateWhatsAppChat({ phone: '9876543210' })).toEqual({ session: wa, created: false })
    expect(m.createSession).not.toHaveBeenCalled()
  })

  it('opens a staff-handled chat on the provider otherwise', async () => {
    m.queryOne.mockResolvedValue(null)
    m.createSession.mockResolvedValue(wa)
    await findOrCreateWhatsAppChat({ phone: '98765 43210', name: ' Asha ' })
    expect(m.createSession).toHaveBeenCalledWith(expect.objectContaining({ channel: 'whatsapp', handler: 'human', contactPhone: '+919876543210', contactName: 'Asha', waAudience: 'customer', waProvider: 'meta', userId: null }))
  })
})

describe('sendTemplateToChat', () => {
  it('only works in WhatsApp chats', async () => {
    await expect(sendTemplateToChat({ ...wa, channel: 'web' }, { adminId: 'a1' }, { slug: 'chat/start', variables: {} })).rejects.toMatchObject({ status: 422 })
  })

  it('refuses a template that is not approved', async () => {
    m.listInboxTemplates.mockResolvedValue({ provider: 'meta', templates: [{ ...tpl, approved: false }] })
    await expect(sendTemplateToChat(wa, { adminId: 'a1' }, { slug: 'chat/start', variables: { '1': 'A', '2': 'B' } })).rejects.toMatchObject({ status: 409 })
    expect(m.sendByTemplate).not.toHaveBeenCalled()
  })

  it('needs every variable filled', async () => {
    await expect(sendTemplateToChat(wa, { adminId: 'a1' }, { slug: 'chat/start', variables: { '1': 'A', '2': '  ' } })).rejects.toMatchObject({ status: 422 })
  })

  it('surfaces a failed send as 502 and records nothing', async () => {
    m.sendByTemplate.mockResolvedValue({ status: 'failed', error: 'Meta said no' })
    await expect(sendTemplateToChat(wa, { adminId: 'a1' }, { slug: 'chat/start', variables: { '1': 'A', '2': 'B' } })).rejects.toMatchObject({ status: 502, message: 'Meta said no' })
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('records the sent template as an already-delivered admin message', async () => {
    m.sendByTemplate.mockResolvedValue({ status: 'sent', providerSid: 'wamid.1' })
    m.postMessage.mockResolvedValue({ id: 'm1' })
    await sendTemplateToChat(wa, { adminId: 'a1' }, { slug: 'chat/start', variables: { '1': 'Asha', '2': 'your order' } })
    expect(m.sendByTemplate).toHaveBeenCalledWith({ channel: 'whatsapp', slug: 'chat/start', to: '+919876543210', variables: { '1': 'Asha', '2': 'your order' }, audience: 'inbox' })
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', adminId: 'a1', text: 'Hi Asha, about your order', status: 'sent', provider: 'meta', providerSid: 'wamid.1', inbound: true }))
  })

  it('stores the text the customer got, not the approved body with its {{n}} slots', async () => {
    m.postMessage.mockResolvedValue({ id: 'm1' })
    const send = (body: string) => {
      m.sendByTemplate.mockResolvedValue({ status: 'sent', providerSid: 'wamid.2', body })
      return sendTemplateToChat(wa, { adminId: 'a1' }, { slug: 'chat/start', variables: { '1': 'Asha', '2': 'your quote' } })
    }
    // An older messaging-service returns the approved body with {{brand_name}} filled but {{n}} left.
    await send('Hi {{1}}, just following up on {{2}}. — from Jeffi Stores team')
    expect(m.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Hi Asha, just following up on your quote. — from Jeffi Stores team' }))
    // A current one returns it filled; that text is kept as is.
    await send('Hi Asha, just following up on your quote. — from Jeffi Stores team')
    expect(m.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'Hi Asha, just following up on your quote. — from Jeffi Stores team' }))
  })
})

describe('renderTemplate', () => {
  it('fills numbered placeholders', () => {
    expect(renderTemplate('Hi {{1}} / {{ 2 }}', { '1': 'A', '2': 'B' })).toBe('Hi A / B')
  })
})
