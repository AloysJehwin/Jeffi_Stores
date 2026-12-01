import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ send: vi.fn(), getTenantSender: vi.fn(), billingTenantId: vi.fn(), postMessage: vi.fn(), takeChat: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: m.billingTenantId }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform', getTenantSender: m.getTenantSender }))
vi.mock('@/lib/messaging/meta-graph', () => ({
  MetaGraphError: class MetaGraphError extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  },
  sendCloudMessage: m.send,
}))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: m.takeChat }))

import { cloudInteractive, interactiveSchema, interactiveText, sendInteractiveToChat } from '@/lib/whatsapp/interactive'
import { MetaGraphError } from '@/lib/messaging/meta-graph'
import { InboxError } from '@/lib/support/inbox/errors'

const agent = { adminId: 'a1', name: 'Asha', lang: 'en' }
const open = () => new Date(Date.now() + 3600_000).toISOString()
const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', wa_audience: 'customer', contact_phone: '+919810000000', wa_window_expires_at: open(), ...over }) as any
const buttons = { type: 'button' as const, body: 'Shall we go ahead?', footer: null, buttons: ['Confirm', 'Cancel'] }
const list = { type: 'list' as const, body: 'Pick a slot', button: 'Choose', rows: [{ title: 'Morning', description: '9 to 12' }, { title: 'Evening' }] }

beforeEach(() => {
  vi.resetAllMocks()
  m.billingTenantId.mockResolvedValue('t1')
  m.getTenantSender.mockResolvedValue({ provider: 'meta', sender: '+1', config: { access_token: 'tok', phone_number_id: 'pn1' } })
  m.send.mockResolvedValue('wamid.X')
  m.takeChat.mockImplementation(async (s: any) => s)
  m.postMessage.mockImplementation(async (i: any) => ({ id: 'm1', text: i.text }))
})

describe('validation (Meta limits)', () => {
  it('accepts up to 3 buttons of 20 characters and rejects the rest', () => {
    expect(interactiveSchema.safeParse(buttons).success).toBe(true)
    expect(interactiveSchema.safeParse({ ...buttons, buttons: ['a', 'b', 'c', 'd'] }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...buttons, buttons: ['x'.repeat(21)] }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...buttons, buttons: [] }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...buttons, body: '' }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...buttons, body: 'x'.repeat(1025) }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...buttons, footer: 'x'.repeat(61) }).success).toBe(false)
  })

  it('a list takes up to 10 rows, titles 24, descriptions 72', () => {
    expect(interactiveSchema.safeParse(list).success).toBe(true)
    expect(interactiveSchema.safeParse({ ...list, rows: Array.from({ length: 11 }, (_, i) => ({ title: `r${i}` })) }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...list, rows: [{ title: 'x'.repeat(25) }] }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...list, rows: [{ title: 'ok', description: 'x'.repeat(73) }] }).success).toBe(false)
    expect(interactiveSchema.safeParse({ ...list, button: 'x'.repeat(21) }).success).toBe(false)
  })

  it('duplicate titles are refused when the message is built', () => {
    expect(() => cloudInteractive('+91981', { ...buttons, buttons: ['Yes', 'yes'] })).toThrow(InboxError)
    expect(() => cloudInteractive('+91981', { ...list, rows: [{ title: 'A' }, { title: 'a' }] })).toThrow(InboxError)
  })
})

describe('message body', () => {
  it('reply buttons carry ids by position and the optional footer', () => {
    const b: any = cloudInteractive('+919810000000', { ...buttons, footer: 'Store' })
    expect(b).toMatchObject({ messaging_product: 'whatsapp', to: '919810000000', type: 'interactive' })
    expect(b.interactive).toEqual({
      type: 'button',
      body: { text: 'Shall we go ahead?' },
      footer: { text: 'Store' },
      action: { buttons: [{ type: 'reply', reply: { id: 'b1', title: 'Confirm' } }, { type: 'reply', reply: { id: 'b2', title: 'Cancel' } }] },
    })
  })

  it('a list is one section of rows', () => {
    const b: any = cloudInteractive('+91981', list)
    expect(b.interactive.type).toBe('list')
    expect(b.interactive.footer).toBeUndefined()
    expect(b.interactive.action).toEqual({ button: 'Choose', sections: [{ title: 'Choose', rows: [{ id: 'r1', title: 'Morning', description: '9 to 12' }, { id: 'r2', title: 'Evening' }] }] })
  })

  it('the thread text is the body then each option on its own line', () => {
    expect(interactiveText(buttons)).toBe('Shall we go ahead?\n▫ Confirm\n▫ Cancel')
    expect(interactiveText(list)).toBe('Pick a slot\n▫ Morning\n▫ Evening')
  })
})

describe('sendInteractiveToChat', () => {
  it('sends from the store number and records an admin message with the provider sid, skipping the relay', async () => {
    await sendInteractiveToChat(session(), buttons, agent)
    expect(m.getTenantSender).toHaveBeenCalledWith('t1', 'whatsapp', 'customer')
    expect(m.send).toHaveBeenCalledWith('pn1', 'tok', expect.objectContaining({ type: 'interactive' }))
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ sender: 'admin', adminId: 'a1', provider: 'meta', providerSid: 'wamid.X', inbound: true, text: 'Shall we go ahead?\n▫ Confirm\n▫ Cancel' }))
  })

  it('409 window_closed and nothing sent once the 24 h window is over', async () => {
    const err = await sendInteractiveToChat(session({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }), buttons, agent).catch(e => e)
    expect(err).toMatchObject({ status: 409, code: 'window_closed' })
    expect(m.send).not.toHaveBeenCalled()
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('only WhatsApp chats on the Meta number', async () => {
    for (const s of [session({ channel: 'web' }), session({ wa_provider: 'aws' })]) {
      expect(await sendInteractiveToChat(s, buttons, agent).catch(e => e)).toMatchObject({ status: 400, code: 'not_meta' })
    }
    expect(m.send).not.toHaveBeenCalled()
  })

  it('a chat without a number cannot send', async () => {
    expect(await sendInteractiveToChat(session({ contact_phone: null, user_id: null }), buttons, agent).catch(e => e)).toBeInstanceOf(InboxError)
  })

  it('a store on another provider has no Meta sender', async () => {
    m.getTenantSender.mockResolvedValue({ provider: 'aws', sender: '+1', config: {} })
    expect(await sendInteractiveToChat(session(), buttons, agent).catch(e => e)).toMatchObject({ status: 409, code: 'no_meta_sender' })
    m.getTenantSender.mockResolvedValue(null)
    expect(await sendInteractiveToChat(session(), buttons, agent).catch(e => e)).toMatchObject({ code: 'no_meta_sender' })
  })

  it('the flagship falls back to the platform env number', async () => {
    m.billingTenantId.mockResolvedValue('platform')
    m.getTenantSender.mockResolvedValue(null)
    vi.stubEnv('META_WHATSAPP_TOKEN', 'ptok')
    vi.stubEnv('META_WHATSAPP_PHONE_NUMBER_ID', 'ppn')
    await sendInteractiveToChat(session(), buttons, agent)
    expect(m.send).toHaveBeenCalledWith('ppn', 'ptok', expect.anything())
    vi.unstubAllEnvs()
  })

  it('a Meta rejection is a 502 and nothing is recorded', async () => {
    m.send.mockRejectedValue(new MetaGraphError('Re-engagement message', 400))
    expect(await sendInteractiveToChat(session(), buttons, agent).catch(e => e)).toMatchObject({ status: 502, message: 'Re-engagement message' })
    expect(m.postMessage).not.toHaveBeenCalled()
  })
})
