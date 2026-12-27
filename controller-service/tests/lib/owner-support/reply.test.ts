import { describe, it, expect, vi, beforeEach } from 'vitest'

// replyToPerson through the real owner service and both real delivery layers; only the stores and the senders are mocked.
vi.mock('server-only', () => ({}))
const wa = vi.hoisted(() => ({ sendWhatsAppDirect: vi.fn<(...a: any[]) => any>(), sendSupportReplyWhatsApp: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/whatsapp', () => wa)
const mail = vi.hoisted(() => ({ sendAuditedMail: vi.fn<(...a: any[]) => any>(), mailShell: vi.fn((o: any) => `<p>${o.title}</p>`), escapeHtml: (s: string) => s }))
vi.mock('@/lib/email/shared', () => mail)
vi.mock('@/lib/email/recipient', () => ({ mailFor: vi.fn(async () => ({ t: (k: string) => k, frame: {}, locale: 'en' })) }))
const tpl = vi.hoisted(() => ({ sendByTemplate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/send-by-template', () => tpl)
vi.mock('@/lib/shared/s3', () => ({ getImportFile: vi.fn(), presignObjectGet: vi.fn(), putObjectBuffer: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@jeffi/api-contracts', () => ({ cloudMediaKind: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(async () => ({ provider: 'meta' })), PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
const outreach = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: outreach.query }) }))
const cap = vi.hoisted(() => ({ captureMode: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/whatsapp', () => cap)
const sup = vi.hoisted(() => ({ isSuppressed: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/suppress', () => sup)
// The real blockOf / windowOpen decide the Team side.
const team = vi.hoisted(() => ({
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  hasTeamNumber: vi.fn<(...a: any[]) => any>(),
  insertMessage: vi.fn<(...a: any[]) => any>(),
  settleMessage: vi.fn<(...a: any[]) => any>(),
  recordConsent: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/team-whatsapp/store')>()), ...team }))
const store = vi.hoisted(() => ({
  addTeamMessage: vi.fn<(...a: any[]) => any>(),
  getConversation: vi.fn<(...a: any[]) => any>(),
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  getMessage: vi.fn<(...a: any[]) => any>(),
  markAwaitingOwner: vi.fn<(...a: any[]) => any>(),
  setMessageStatus: vi.fn<(...a: any[]) => any>(),
  linkOwner: vi.fn<(...a: any[]) => any>(),
  openConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/store', () => store)

import { replyToPerson } from '@controller/lib/owner-support/reply'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import type { SupportChannel } from '@controller/lib/owner-support/types'

const OWNER = '77777777-7777-4777-8777-777777777777'
const TENANT = '55555555-5555-4555-8555-555555555555'
const CONV = '11111111-1111-4111-8111-111111111111'
const NEW_CONV = '13333333-3333-4333-8333-333333333333'
const CHAT = '21111111-1111-4111-8111-111111111111'
const author = { id: '44444444-4444-4444-8444-444444444444', name: 'Test Member' }
const SOON = new Date(Date.now() + 3_600_000).toISOString()

const state = (channel: string, over: Record<string, unknown> = {}) => ({ channel, reachable: true, refusal: null, number: null, windowOpen: false, windowExpiresAt: null, marketing: false, ...over })
const person = (over: Record<string, unknown> = {}) =>
  ({
    key: 'o:' + OWNER,
    id: CONV,
    name: 'Test Owner',
    store: 'Test Store',
    phone: '+15555550123',
    email: 'owner@example.test',
    ownerId: OWNER,
    tenantId: TENANT,
    status: 'open',
    owner: { id: CONV, ownerId: OWNER },
    ownerConversationIds: [CONV],
    team: null,
    teamConversationIds: [],
    channels: [state('chat'), state('whatsapp', { number: 'ecom' }), state('email')],
    replyChannel: 'whatsapp',
    ...over,
  }) as unknown as PersonDetail
// A lead's Team chat as the person carries it, and its row as the Team store reads it.
const lead = (over: Record<string, unknown> = {}) =>
  person({ key: 'p:5555550188', id: CHAT, ownerId: null, tenantId: null, owner: null, ownerConversationIds: [], team: { id: CHAT }, teamConversationIds: [CHAT], channels: [state('whatsapp', { number: 'team' })], ...over })
const chatRow = (over: Record<string, unknown> = {}) => ({
  id: CHAT,
  phone: '+15555550188',
  contact_id: null,
  contact_status: null,
  consent_whatsapp_at: null,
  opted_out_at: null,
  suppressed: false,
  last_inbound_at: '2026-12-20T09:00:00.000Z',
  consent_at: null,
  wa_window_expires_at: SOON,
  ...over,
})
const ownerRow = (over: Record<string, unknown> = {}) => ({
  id: CONV,
  channel: 'whatsapp',
  contact_phone: '+15555550123',
  contact_email: null,
  subject: 'Payout',
  reply_token: 'abcdef0123456789abcd',
  wa_window_expires_at: null,
  last_email_message_id: 'mail-1@example.test',
  ...over,
})

let stored: any = null
let queued: any = null

beforeEach(() => {
  vi.clearAllMocks()
  store.getConversationRow.mockReset()
  team.getConversationRow.mockReset()
  cap.captureMode.mockReturnValue(false)
  sup.isSuppressed.mockResolvedValue(false)
  outreach.query.mockResolvedValue({ rows: [{ id: 'out-1' }] })
  store.getConversationRow.mockImplementation(async (id: string) => ownerRow({ id }))
  store.getConversation.mockImplementation(async (id: string) => ({ id, ownerEmail: 'owner@example.test' }))
  store.addTeamMessage.mockImplementation(async (m: any) => {
    stored = { id: 'om-1', conversationId: m.conversationId, sender: 'admin', kind: m.kind, channel: m.channel, body: m.body, authorId: m.authorId, authorName: m.authorName, status: m.kind === 'note' ? 'internal' : 'sending', error: null, aiDrafted: !!m.aiDrafted, viaTemplate: false, attachments: [], createdAt: '2026-12-20T10:00:00.000Z' }
    return stored
  })
  store.setMessageStatus.mockImplementation(async (id: string, status: string, extra: any = {}) => ({ ...stored, id, status, error: extra.error ?? null }))
  store.openConversation.mockResolvedValue({ id: NEW_CONV })
  team.hasTeamNumber.mockResolvedValue(true)
  team.getConversationRow.mockResolvedValue(chatRow())
  team.insertMessage.mockImplementation(async (m: any) => {
    queued = { id: m.kind === 'note' ? 'tn-1' : 'tm-1', conversationId: m.conversationId, direction: 'out', kind: m.kind, body: m.body, templateSlug: m.templateSlug ?? null, status: m.status ?? null, error: null, createdAt: '2026-12-20T11:00:00.000Z' }
    return queued
  })
  team.settleMessage.mockImplementation(async (id: string, s: any) => ({ ...queued, id, status: s.status, error: s.error ?? null }))
  wa.sendWhatsAppDirect.mockResolvedValue('wamid.test')
  wa.sendSupportReplyWhatsApp.mockResolvedValue(true)
  mail.sendAuditedMail.mockResolvedValue({ messageId: 'mid-1' })
})

const reply = (p: PersonDetail, channel: SupportChannel, body = 'Your payout is on its way', extra: { aiDrafted?: boolean } = {}) =>
  replyToPerson({ person: p, channel, kind: 'message', body, author, ...extra })

describe('replyToPerson: the channel', () => {
  it('goes out on the channel Support picked, not the one the conversation was last on', async () => {
    const r = await reply(person(), 'email')
    expect(store.addTeamMessage).toHaveBeenCalledWith({ conversationId: CONV, channel: 'email', kind: 'message', body: 'Your payout is on its way', authorId: author.id, authorName: 'Test Member', aiDrafted: undefined })
    expect(mail.sendAuditedMail).toHaveBeenCalledTimes(1)
    expect(mail.sendAuditedMail.mock.calls[0][0]).toMatchObject({ to: 'owner@example.test', subject: 'Re: Payout', text: 'Your payout is on its way', inReplyTo: '<mail-1@example.test>', entityId: CONV })
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(wa.sendSupportReplyWhatsApp).not.toHaveBeenCalled()
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'sent', { error: null, provider: 'email', providerMessageId: 'mid-1' })
    expect(store.markAwaitingOwner).toHaveBeenCalledWith(CONV)
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: CONV }, message: { id: 'om-1', channel: 'email', number: null, owner: { status: 'sent' } } })
  })

  it('"All" sends on their last channel (the replyChannel the inbox worked out): here WhatsApp from the ecom number', async () => {
    store.getConversationRow.mockImplementation(async (id: string) => ownerRow({ id, wa_window_expires_at: SOON }))
    const p = person({ replyChannel: 'whatsapp' })
    const r = await reply(p, p.replyChannel!)
    expect(wa.sendWhatsAppDirect).toHaveBeenCalledWith({ phone: '+15555550123', text: 'Your payout is on its way', kind: 'owner_support_reply', audience: 'ecom' })
    expect(mail.sendAuditedMail).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, message: { channel: 'whatsapp', number: 'ecom' } })
  })

  it('Website: the Help chat needs no send; an owner known only by number is linked to the conversation first', async () => {
    const r = await reply(person({ owner: { id: CONV, ownerId: null } }), 'chat', 'Hello there', { aiDrafted: true })
    expect(store.linkOwner).toHaveBeenCalledWith(CONV, OWNER)
    expect(store.addTeamMessage).toHaveBeenCalledWith(expect.objectContaining({ channel: 'chat', aiDrafted: true }))
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'sent', { error: null, provider: 'chat', providerMessageId: null })
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(mail.sendAuditedMail).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: CONV } })
  })

  it('an owner with no conversation yet gets one opened on that channel', async () => {
    const p = person({ owner: null, ownerConversationIds: [], channels: [state('chat'), state('email')] })
    const r = await reply(p, 'email')
    expect(store.openConversation).toHaveBeenCalledWith({ ownerId: OWNER, tenantId: TENANT, channel: 'email', contactName: 'Test Owner', contactEmail: 'owner@example.test' })
    expect(store.addTeamMessage).toHaveBeenCalledWith(expect.objectContaining({ conversationId: NEW_CONV, channel: 'email' }))
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: NEW_CONV } })
    await reply(p, 'chat')
    expect(store.openConversation).toHaveBeenLastCalledWith({ ownerId: OWNER, tenantId: TENANT, channel: 'chat', contactName: 'Test Owner', contactEmail: null })
  })

  it('WhatsApp on the ecom number goes into the owner conversation even when they also have a Team chat', async () => {
    const p = person({ team: { id: CHAT }, teamConversationIds: [CHAT] })
    const r = await reply(p, 'whatsapp')
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: CONV } })
  })
})

describe('replyToPerson: refusals', () => {
  it.each([
    ['email', [state('email', { reachable: false, refusal: 'no_email' })], 'no_email'],
    ['whatsapp', [state('whatsapp', { reachable: false, refusal: 'no_consent', number: 'team' })], 'no_consent'],
    ['whatsapp', [state('whatsapp', { reachable: false, refusal: 'opted_out', number: 'team' })], 'opted_out'],
    ['chat', [state('whatsapp', { number: 'team' })], 'no_owner'],
    ['email', [], 'no_email'],
    ['whatsapp', [], 'no_phone'],
  ])('%s they cannot be reached on is refused (%#) and nothing is stored or sent', async (channel, channels, code) => {
    const r = await reply(lead({ channels }), channel as SupportChannel)
    expect(r).toEqual({ ok: false, code })
    expect(store.addTeamMessage).not.toHaveBeenCalled()
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(wa.sendSupportReplyWhatsApp).not.toHaveBeenCalled()
    expect(mail.sendAuditedMail).not.toHaveBeenCalled()
  })

  it('the Team chat is checked again on send: an opt-out since the page loaded is refused', async () => {
    team.getConversationRow.mockResolvedValue(chatRow({ opted_out_at: '2026-12-20T09:30:00.000Z' }))
    expect(await reply(lead(), 'whatsapp')).toEqual({ ok: false, code: 'opted_out' })
    sup.isSuppressed.mockResolvedValue(true)
    team.getConversationRow.mockResolvedValue(chatRow())
    expect(await reply(lead(), 'whatsapp')).toEqual({ ok: false, code: 'suppressed' })
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
  })
})

describe('replyToPerson: WhatsApp inside and outside the 24-hour window', () => {
  it('ecom number, outside the window: the approved support/reply template, cut to 1000 characters', async () => {
    const r = await reply(person(), 'whatsapp', 'x'.repeat(1200))
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(wa.sendSupportReplyWhatsApp).toHaveBeenCalledWith({ phone: '+15555550123', message: 'x'.repeat(1000), audience: 'ecom' })
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'sent', { error: null, provider: 'whatsapp-template', providerMessageId: null })
    expect(r).toMatchObject({ ok: true, message: { owner: { status: 'sent' } } })
  })

  it('ecom number, inside the window: free text; a refused send stays as failed', async () => {
    store.getConversationRow.mockImplementation(async (id: string) => ownerRow({ id, wa_window_expires_at: SOON }))
    await reply(person(), 'whatsapp')
    expect(store.setMessageStatus).toHaveBeenLastCalledWith('om-1', 'sent', { error: null, provider: 'whatsapp', providerMessageId: 'wamid.test' })
    expect(wa.sendSupportReplyWhatsApp).not.toHaveBeenCalled()
    wa.sendWhatsAppDirect.mockResolvedValue(null)
    const r = await reply(person(), 'whatsapp')
    expect(store.setMessageStatus).toHaveBeenLastCalledWith('om-1', 'failed', expect.objectContaining({ provider: null, error: expect.stringContaining('WhatsApp did not send it') }))
    expect(r).toMatchObject({ ok: true, message: { owner: { status: 'failed' } } })
    expect(store.markAwaitingOwner).toHaveBeenCalledTimes(1)
  })

  it('Team number, inside the window: free text from the Team number', async () => {
    const r = await reply(lead(), 'whatsapp', 'Hello there')
    expect(team.getConversationRow).toHaveBeenCalledWith(CHAT)
    expect(team.insertMessage).toHaveBeenCalledWith({ conversationId: CHAT, direction: 'out', kind: 'text', templateSlug: null, body: 'Hello there', status: 'queued', authorId: author.id, authorName: 'Test Member' })
    expect(wa.sendWhatsAppDirect).toHaveBeenCalledWith({ phone: '+15555550188', text: 'Hello there', kind: 'team_whatsapp_reply', audience: 'team' })
    expect(team.settleMessage).toHaveBeenCalledWith('tm-1', { status: 'sent', provider: 'meta', providerMessageId: 'wamid.test' })
    expect(store.addTeamMessage).not.toHaveBeenCalled()
    expect(r).toEqual({ ok: true, target: { kind: 'team', id: CHAT }, message: { id: 'tm-1', at: '2026-12-20T11:00:00.000Z', channel: 'whatsapp', number: 'team', team: expect.objectContaining({ status: 'sent' }) } })
  })

  it('Team number, outside the window: the support/reply template', async () => {
    team.getConversationRow.mockResolvedValue(chatRow({ wa_window_expires_at: null }))
    await reply(lead(), 'whatsapp', 'y'.repeat(1100))
    expect(team.insertMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'template', templateSlug: 'support/reply', body: 'y'.repeat(1100) }))
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(wa.sendSupportReplyWhatsApp).toHaveBeenCalledWith({ phone: '+15555550188', message: 'y'.repeat(1000), audience: 'team' })
    expect(team.settleMessage).toHaveBeenCalledWith('tm-1', { status: 'sent', provider: 'whatsapp-template' })
  })

  it('outside production a Team send is stored as captured and nothing leaves', async () => {
    cap.captureMode.mockReturnValue(true)
    const r = await reply(lead(), 'whatsapp')
    expect(team.settleMessage).toHaveBeenCalledWith('tm-1', { status: 'captured', provider: 'capture' })
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(wa.sendSupportReplyWhatsApp).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, message: { team: { status: 'captured' } } })
  })
})

describe('replyToPerson: a member confirms a lead agreed', () => {
  const closed = (refusal: string) => lead({ channels: [state('whatsapp', { reachable: false, refusal, number: 'team' })] })
  const send = (p: PersonDetail, consent?: boolean) => replyToPerson({ person: p, channel: 'whatsapp', kind: 'message', body: 'Your site is ready', consent, author })

  it('saves it with their name, then sends', async () => {
    team.recordConsent.mockImplementation(async () => expect(team.insertMessage).not.toHaveBeenCalled())
    const r = await send(closed('no_consent'), true)
    expect(team.recordConsent).toHaveBeenCalledWith(CHAT, author.id)
    expect(r).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT } })
  })

  it('opens nothing else: an opt-out, the do-not-contact list and a missing number stay closed, and a chat that is open records nothing', async () => {
    for (const code of ['opted_out', 'suppressed', 'no_number']) expect(await send(closed(code), true)).toEqual({ ok: false, code })
    expect(await send(closed('no_consent'))).toEqual({ ok: false, code: 'no_consent' })
    expect(await send(lead(), true)).toMatchObject({ ok: true })
    expect(team.recordConsent).not.toHaveBeenCalled()
  })
})

describe('replyToPerson: notes', () => {
  it('a note on the Team number stays in the Team chat; nothing is checked or sent', async () => {
    const r = await replyToPerson({ person: lead({ channels: [state('whatsapp', { reachable: false, refusal: 'no_consent', number: 'team' })] }), channel: 'whatsapp', kind: 'note', body: 'Called them', author })
    expect(team.insertMessage).toHaveBeenCalledWith({ conversationId: CHAT, direction: 'out', kind: 'note', body: 'Called them', authorId: author.id, authorName: 'Test Member' })
    expect(team.getConversationRow).not.toHaveBeenCalled()
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT }, message: { id: 'tn-1', number: 'team' } })
  })

  it('a note on another channel goes to the owner conversation, unsent', async () => {
    const r = await replyToPerson({ person: person({ team: { id: CHAT }, teamConversationIds: [CHAT] }), channel: 'email', kind: 'note', body: 'Asked finance', author })
    expect(store.addTeamMessage).toHaveBeenCalledWith({ conversationId: CONV, channel: 'email', kind: 'note', body: 'Asked finance', authorId: author.id, authorName: 'Test Member', aiDrafted: undefined })
    expect(store.setMessageStatus).not.toHaveBeenCalled()
    expect(mail.sendAuditedMail).not.toHaveBeenCalled()
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: CONV }, message: { owner: { kind: 'note', status: 'internal' } } })
  })

  it('a lead with no owner conversation keeps every note in the Team chat; with neither there is nowhere to put it', async () => {
    const r = await replyToPerson({ person: lead(), channel: 'email', kind: 'note', body: 'Prefers mail', author })
    expect(r).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT } })
    expect(await replyToPerson({ person: lead({ team: null, teamConversationIds: [] }), channel: 'email', kind: 'note', body: 'x', author })).toEqual({ ok: false, code: 'not_found' })
  })
})
