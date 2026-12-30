import { describe, it, expect, vi, beforeEach } from 'vitest'

const store = vi.hoisted(() => ({
  addOwnerMessage: vi.fn<(...a: any[]) => any>(),
  addSystemNote: vi.fn<(...a: any[]) => any>(),
  findOwnerByEmail: vi.fn<(...a: any[]) => any>(),
  findOwnerByPhone: vi.fn<(...a: any[]) => any>(),
  openConversation: vi.fn<(...a: any[]) => any>(),
  getConversation: vi.fn<(...a: any[]) => any>(),
  listMessages: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/store', () => store)
const pool = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
const ai = vi.hoisted(() => ({ aiChat: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/ai-client', () => ai)
const news = vi.hoisted(() => ({ stopWhatsAppNews: vi.fn() }))
vi.mock('@controller/lib/ecom/whatsapp-opt-in', () => news)

import { handleOwnerChat, handleOwnerEmail, handleOwnerWhatsApp } from '@controller/lib/owner-support/inbound'
import { DRAFT_FEATURE, draftReply } from '@controller/lib/owner-support/ai-draft'

const msg = { id: 'm-1' }
beforeEach(() => {
  vi.clearAllMocks()
  store.openConversation.mockResolvedValue({ id: 'c-1' })
  store.addOwnerMessage.mockResolvedValue(msg)
  pool.query.mockResolvedValue({ rows: [] })
})

describe('handleOwnerWhatsApp', () => {
  const wa = { provider: 'twilio' as const, providerSid: 'SM1', from: 'whatsapp:+919876543210', to: 'whatsapp:+18722704479', text: ' Help ', profileName: 'Ravi', media: [] as any[] }

  it('keys the conversation to the owner matched by phone', async () => {
    store.findOwnerByPhone.mockResolvedValue({ ownerId: 'o-1', tenantId: 't-1', name: 'Ravi K', email: 'r@x.in' })
    expect(await handleOwnerWhatsApp(wa)).toEqual({ conversationId: 'c-1', message: msg })
    expect(store.openConversation).toHaveBeenCalledWith({ ownerId: 'o-1', tenantId: 't-1', channel: 'whatsapp', contactName: 'Ravi', contactPhone: '+919876543210' })
    expect(store.addOwnerMessage).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'c-1', body: 'Help', provider: 'twilio', providerMessageId: 'SM1', attachments: [] }))
  })

  it('an unknown number still lands, unmatched; media-only names the attachments; a retry returns null', async () => {
    store.findOwnerByPhone.mockResolvedValue(null)
    await handleOwnerWhatsApp({ ...wa, text: '', media: [{ ref: 'u', mime: 'image/png', filename: 'a.png' }] })
    expect(store.openConversation.mock.calls[0][0]).toMatchObject({ ownerId: null, tenantId: null })
    expect(store.addOwnerMessage.mock.calls[0][0]).toMatchObject({ body: '[1 attachment(s) on WhatsApp]', attachments: [{ name: 'a.png', mime: 'image/png', size: null }] })
    store.addOwnerMessage.mockResolvedValue(null)
    expect(await handleOwnerWhatsApp(wa)).toBeNull()
    expect(await handleOwnerWhatsApp({ ...wa, text: '   ' })).toBeNull()
    expect(news.stopWhatsAppNews).not.toHaveBeenCalled()
  })

  it('STOP ends our WhatsApp news and still reaches the inbox', async () => {
    store.findOwnerByPhone.mockResolvedValue(null)
    expect(await handleOwnerWhatsApp({ ...wa, text: 'Stop' })).toEqual({ conversationId: 'c-1', message: msg })
    expect(news.stopWhatsAppNews).toHaveBeenCalledWith('+919876543210')
  })
})

describe('handleOwnerEmail', () => {
  const mail = { sesId: 'ses-1', messageId: 'm@x', from: ' A@X.in ', fromName: 'A', subject: 'Payout', text: 'Where is it?', token: null, verified: true, attachments: [] as any[] }

  it('a verified sender is matched to the owner', async () => {
    store.findOwnerByEmail.mockResolvedValue({ ownerId: 'o-1', tenantId: null, name: 'A', email: 'a@x.in' })
    await handleOwnerEmail(mail)
    expect(store.findOwnerByEmail).toHaveBeenCalledWith('a@x.in')
    expect(store.openConversation.mock.calls[0][0]).toMatchObject({ ownerId: 'o-1', channel: 'email', contactEmail: 'a@x.in', subject: 'Payout' })
    expect(store.addSystemNote).not.toHaveBeenCalled()
    expect(store.addOwnerMessage.mock.calls[0][0]).toMatchObject({ provider: 'ses', providerMessageId: 'ses-1', emailMessageId: 'm@x' })
  })

  it('an unverified sender is never matched and gets a system note', async () => {
    await handleOwnerEmail({ ...mail, verified: false })
    expect(store.findOwnerByEmail).not.toHaveBeenCalled()
    expect(store.openConversation.mock.calls[0][0]).toMatchObject({ ownerId: null })
    expect(store.addSystemNote).toHaveBeenCalledWith('c-1', 'email', expect.stringContaining('not verified'))
  })

  it('a help+token reply from the same person continues that conversation', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'c-9' }] }).mockResolvedValue({ rows: [] })
    expect(await handleOwnerEmail({ ...mail, token: 'tok' })).toEqual({ conversationId: 'c-9', message: msg })
    expect(pool.query.mock.calls[0][1]).toEqual(['tok', 'a@x.in'])
    expect(store.openConversation).not.toHaveBeenCalled()
    expect(await handleOwnerEmail({ ...mail, text: '', attachments: [] })).toBeNull()
  })
})

it('handleOwnerChat opens the chat conversation for the selected store', async () => {
  expect(await handleOwnerChat({ id: 'o-1', email: 'a@x.in', name: null }, 't-1', 'Hi')).toEqual({ conversationId: 'c-1', message: msg })
  expect(store.openConversation).toHaveBeenCalledWith({ ownerId: 'o-1', tenantId: 't-1', channel: 'chat', contactName: null, contactEmail: 'a@x.in' })
})

describe('draftReply', () => {
  it('asks the gateway with the platform namespace and the transcript, notes as background', async () => {
    store.getConversation.mockResolvedValue({ id: 'c-1', channel: 'whatsapp', ownerName: 'Ravi', ownerEmail: 'r@x.in', tenantName: 'Acme', tenantSlug: 'acme', subject: null })
    store.listMessages.mockResolvedValue([
      { sender: 'owner', kind: 'message', body: 'Store down', authorName: null },
      { sender: 'admin', kind: 'note', body: 'Node rebooting', authorName: 'Asha' },
    ])
    ai.aiChat.mockResolvedValue({ content: '  Back in 10 minutes.  ' })
    expect(await draftReply('c-1', 'Asha')).toBe('Back in 10 minutes.')
    const req = ai.aiChat.mock.calls[0][0]
    expect(req).toMatchObject({ feature: DRAFT_FEATURE, cacheNamespace: 'platform' })
    expect(req.messages[0].content).toContain('WhatsApp')
    expect(req.messages[1].content).toContain('Owner: Store down')
    expect(req.messages[1].content).toContain('Internal note (Asha): Node rebooting')
    expect(req.messages[1].content).toContain('Store: Acme (acme)')
    expect(req.messages[0].content).toContain('Write it in English, the language the owner writes in')
  })

  it('null for an unknown conversation or an empty answer; gateway errors propagate', async () => {
    store.getConversation.mockResolvedValue(null)
    expect(await draftReply('c-x', 'A')).toBeNull()
    store.getConversation.mockResolvedValue({ id: 'c-1', channel: 'email', ownerName: null, contactName: null, tenantName: null })
    store.listMessages.mockResolvedValue([])
    ai.aiChat.mockResolvedValue({ content: '' })
    expect(await draftReply('c-1', 'A')).toBeNull()
    ai.aiChat.mockRejectedValue(new Error('gateway 502'))
    await expect(draftReply('c-1', 'A')).rejects.toThrow('gateway 502')
  })
})
