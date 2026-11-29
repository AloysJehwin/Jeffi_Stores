import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const wa = vi.hoisted(() => ({ sendWhatsAppDirect: vi.fn<(...a: any[]) => any>(), sendSupportReplyWhatsApp: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/whatsapp', () => wa)
const mail = vi.hoisted(() => ({ sendAuditedMail: vi.fn<(...a: any[]) => any>(), mailShell: vi.fn((o: any) => `<p>${o.title}</p>`), escapeHtml: (s: string) => s }))
vi.mock('@/lib/email/shared', () => mail)

import { deliverReply, type DeliveryTarget } from '@controller/lib/owner-support/deliver'
import { ownerHelpAddress, parseOwnerHelpAddress } from '@controller/lib/owner-support/address'

const base: DeliveryTarget = {
  id: 'c-1',
  channel: 'whatsapp',
  contactPhone: '+919876543210',
  contactEmail: null,
  ownerEmail: 'o@x.in',
  subject: null,
  replyToken: 'abcdef0123456789abcd',
  waWindowExpiresAt: null,
  lastEmailMessageId: null,
}
const soon = () => new Date(Date.now() + 3_600_000).toISOString()

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})
afterEach(() => vi.unstubAllEnvs())

describe('deliverReply', () => {
  it('Help chat replies need no send', async () => {
    expect(await deliverReply({ ...base, channel: 'chat' }, 'hi', 'Asha')).toEqual({ ok: true, error: null, provider: 'chat', providerMessageId: null })
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
  })

  it('WhatsApp inside the window: free text from the ecom number', async () => {
    wa.sendWhatsAppDirect.mockResolvedValue('wamid.9')
    const r = await deliverReply({ ...base, waWindowExpiresAt: soon() }, 'On it', 'Asha')
    expect(r).toMatchObject({ ok: true, providerMessageId: 'wamid.9' })
    expect(wa.sendWhatsAppDirect).toHaveBeenCalledWith({ phone: base.contactPhone, text: 'On it', kind: 'owner_support_reply', audience: 'ecom' })
  })

  it('WhatsApp outside the window: the approved template; a refusal is a clear failure', async () => {
    wa.sendSupportReplyWhatsApp.mockResolvedValue(true)
    expect((await deliverReply(base, 'x'.repeat(1200), 'Asha')).ok).toBe(true)
    expect(wa.sendSupportReplyWhatsApp.mock.calls[0][0]).toMatchObject({ audience: 'ecom' })
    expect(wa.sendSupportReplyWhatsApp.mock.calls[0][0].message).toHaveLength(1000)
    wa.sendSupportReplyWhatsApp.mockResolvedValue(false)
    expect(await deliverReply(base, 'x', 'Asha')).toMatchObject({ ok: false, error: expect.stringContaining('template') })
    wa.sendWhatsAppDirect.mockResolvedValue(null)
    expect(await deliverReply({ ...base, waWindowExpiresAt: soon() }, 'x', 'Asha')).toMatchObject({ ok: false, error: expect.stringContaining('Site Controls') })
    expect(await deliverReply({ ...base, contactPhone: null }, 'x', 'Asha')).toMatchObject({ ok: false, error: 'No WhatsApp number for this owner' })
  })

  it('email: Reply-To brings the answer back, threaded; a skipped send fails', async () => {
    mail.sendAuditedMail.mockResolvedValue({ messageId: 'mid-1' })
    const c = { ...base, channel: 'email' as const, contactEmail: 'a@b.in', subject: 'Payout', lastEmailMessageId: 'x@y' }
    expect(await deliverReply(c, 'Done', 'Asha')).toMatchObject({ ok: true, provider: 'email', providerMessageId: 'mid-1' })
    expect(mail.sendAuditedMail.mock.calls[0][0]).toMatchObject({
      to: 'a@b.in',
      subject: 'Re: Payout',
      replyTo: 'help+abcdef0123456789abcd@reply.jeffistores.in',
      inReplyTo: '<x@y>',
      entityType: 'owner_support_conversations',
      entityId: 'c-1',
    })
    mail.sendAuditedMail.mockResolvedValue({})
    expect((await deliverReply({ ...c, contactEmail: null, subject: 'Re: Hi' }, 'Done', 'Asha')).ok).toBe(false)
    expect(mail.sendAuditedMail.mock.calls[1][0]).toMatchObject({ to: 'o@x.in', subject: 'Re: Hi' })
    mail.sendAuditedMail.mockRejectedValue(new Error('SES down'))
    expect(await deliverReply(c, 'Done', 'Asha')).toMatchObject({ ok: false, error: 'SES down' })
    expect(await deliverReply({ ...c, contactEmail: null, ownerEmail: null }, 'Done', 'Asha')).toMatchObject({ ok: false, error: 'No email address for this owner' })
  })
})

describe('owner help address', () => {
  it('formats and parses help@ and help+token@ on the reply domain only', () => {
    expect(ownerHelpAddress()).toBe('help@reply.jeffistores.in')
    expect(ownerHelpAddress('abcdef0123456789')).toBe('help+abcdef0123456789@reply.jeffistores.in')
    expect(parseOwnerHelpAddress('Jeffi <HELP@reply.jeffistores.in>')).toEqual({ token: null })
    expect(parseOwnerHelpAddress('help+ABCDEF0123456789@reply.jeffistores.in')).toEqual({ token: 'abcdef0123456789' })
    expect(parseOwnerHelpAddress('help+short@reply.jeffistores.in')).toBeNull()
    expect(parseOwnerHelpAddress('help@other.in')).toBeNull()
    expect(parseOwnerHelpAddress('reply+acme.abcdef0123456789@reply.jeffistores.in')).toBeNull()
    vi.stubEnv('REPLY_MAIL_DOMAIN', 'r.test')
    expect(parseOwnerHelpAddress('help@r.test')).toEqual({ token: null })
  })
})
