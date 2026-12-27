import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const net = vi.hoisted(() => ({ resilientFetch: vi.fn<(...a: any[]) => any>() }))
vi.mock('@jeffi/resilience', async importOriginal => ({ ...(await importOriginal<typeof import('@jeffi/resilience')>()), resilientFetch: net.resilientFetch }))
const lib = vi.hoisted(() => ({ messagingTenant: vi.fn<(...a: any[]) => any>(), serviceToken: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/messaging/library', () => lib)
const tpl = vi.hoisted(() => ({ sendByTemplate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/send-by-template', () => tpl)
const cap = vi.hoisted(() => ({ captureMode: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/whatsapp', () => cap)
// The real Team deliver (sendTemplate) runs behind these.
const wa = vi.hoisted(() => ({ sendWhatsAppDirect: vi.fn<(...a: any[]) => any>(), sendSupportReplyWhatsApp: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/whatsapp', () => wa)
vi.mock('@/lib/shared/s3', () => ({ getImportFile: vi.fn(), presignObjectGet: vi.fn(), putObjectBuffer: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@jeffi/api-contracts', () => ({ cloudMediaKind: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(async () => ({ provider: 'meta' })), PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [{ id: 'out-1' }] })) }) }))
const sup = vi.hoisted(() => ({ isSuppressed: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/suppress', () => sup)
const team = vi.hoisted(() => ({
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  hasTeamNumber: vi.fn<(...a: any[]) => any>(),
  insertMessage: vi.fn<(...a: any[]) => any>(),
  recordConsent: vi.fn<(...a: any[]) => any>(),
  settleMessage: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/team-whatsapp/store')>()), ...team }))
vi.mock('@controller/lib/owner-support/service', () => ({ postTeamMessage: vi.fn() }))
const store = vi.hoisted(() => ({
  addTeamMessage: vi.fn<(...a: any[]) => any>(),
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  markAwaitingOwner: vi.fn<(...a: any[]) => any>(),
  setMessageStatus: vi.fn<(...a: any[]) => any>(),
  linkOwner: vi.fn<(...a: any[]) => any>(),
  openConversation: vi.fn<(...a: any[]) => any>(),
  CAPTURE_PROVIDER: 'capture',
  TEMPLATE_PROVIDER: 'whatsapp-template',
}))
vi.mock('@controller/lib/owner-support/store', () => store)

import { listTemplates, prepareTemplate, sendOwnerTemplate, sendPersonTemplate, TemplatesUnavailable } from '@controller/lib/owner-support/templates'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'
import type { TemplateOption } from '@/lib/support/inbox-types'

const OWNER = '77777777-7777-4777-8777-777777777777'
const CONV = '11111111-1111-4111-8111-111111111111'
const CHAT = '21111111-1111-4111-8111-111111111111'
const author = { id: '44444444-4444-4444-8444-444444444444', name: 'Test Member' }

const HELLO: TemplateOption = { slug: 'support/hello', name: 'Support hello', body: 'Hi {{1}}, thanks for your interest.', variables: ['1'], category: 'UTILITY', header: null, approved: true }
const OFFER: TemplateOption = { slug: 'promo/offer', name: 'Offer', body: 'A new offer for {{1}}.', variables: ['1'], category: 'MARKETING', header: null, approved: true }
const INVOICE: TemplateOption = { slug: 'support/invoice', name: 'Invoice', body: 'Your invoice is attached.', variables: [], category: 'UTILITY', header: 'document', approved: true }
const DRAFT: TemplateOption = { slug: 'support/draft', name: 'Draft', body: 'Soon.', variables: [], category: 'UTILITY', header: null, approved: false }
const INTRO: TemplateOption = { slug: 'team/intro', name: 'Intro', body: 'Hello from the team, {{1}}.', variables: ['1'], category: 'UTILITY', header: null, approved: true }
// Each number has its own list.
const LISTS = { ecom: [HELLO, OFFER, INVOICE, DRAFT], team: [HELLO, OFFER, INTRO] }
const SEND = { slug: 'support/hello', variables: { 1: 'Test Owner' }, text: 'Hi Test Owner, thanks for your interest.' }

const chatState = { channel: 'chat', reachable: true, refusal: null, number: null, windowOpen: false, windowExpiresAt: null, marketing: false }
const person = (wa: Record<string, unknown> | null, over: Record<string, unknown> = {}) =>
  ({
    key: 'o:' + OWNER,
    id: CONV,
    name: 'Test Owner',
    ownerId: OWNER,
    owner: { id: CONV, ownerId: OWNER },
    ownerConversationIds: [CONV],
    team: { id: CHAT },
    teamConversationIds: [CHAT],
    channels: [chatState, ...(wa ? [{ ...chatState, channel: 'whatsapp', number: 'ecom', ...wa }] : [])],
    ...over,
  }) as unknown as PersonDetail
const chatRow = (over: Record<string, unknown> = {}) => ({ id: CHAT, phone: '+15555550188', contact_id: null, opted_out_at: null, suppressed: false, last_inbound_at: '2026-12-20T09:00:00.000Z', wa_window_expires_at: null, ...over })

let stored: any = null
let queued: any = null

beforeEach(() => {
  vi.clearAllMocks()
  net.resilientFetch.mockReset()
  team.getConversationRow.mockReset()
  store.getConversationRow.mockReset()
  net.resilientFetch.mockImplementation(async (_service: string, url: string) => ({
    ok: true,
    status: 200,
    json: async () => ({ provider: 'meta', templates: url.endsWith('audience=team') ? LISTS.team : LISTS.ecom }),
  }))
  lib.messagingTenant.mockResolvedValue({ tenantId: 'tenant-test', slug: 'test' })
  lib.serviceToken.mockReturnValue('svc-token')
  cap.captureMode.mockReturnValue(false)
  sup.isSuppressed.mockResolvedValue(false)
  tpl.sendByTemplate.mockResolvedValue({ status: 'sent', providerSid: 'wamid.tpl' })
  store.getConversationRow.mockResolvedValue({ id: CONV, contact_phone: '+15555550123' })
  store.addTeamMessage.mockImplementation(async (m: any) => {
    stored = { id: 'om-1', conversationId: m.conversationId, channel: m.channel, kind: m.kind, body: m.body, status: 'sending', error: null, createdAt: '2026-12-20T10:00:00.000Z' }
    return stored
  })
  store.setMessageStatus.mockImplementation(async (id: string, status: string, extra: any = {}) => ({ ...stored, id, status, error: extra.error ?? null }))
  team.hasTeamNumber.mockResolvedValue(true)
  team.getConversationRow.mockResolvedValue(chatRow())
  team.insertMessage.mockImplementation(async (m: any) => {
    queued = { id: 'tm-1', conversationId: m.conversationId, kind: m.kind, templateSlug: m.templateSlug ?? null, body: m.body, status: m.status, error: null, createdAt: '2026-12-20T11:00:00.000Z' }
    return queued
  })
  team.settleMessage.mockImplementation(async (id: string, s: any) => ({ ...queued, id, status: s.status, error: s.error ?? null }))
})

describe('listTemplates', () => {
  it('reads the templates of one number from messaging-service, as the platform', async () => {
    expect(await listTemplates('team')).toEqual({ provider: 'meta', templates: LISTS.team })
    expect(lib.serviceToken).toHaveBeenCalledWith('tenant-test', 'test')
    const [service, url, init] = net.resilientFetch.mock.calls[0]
    expect(service).toBe('messaging')
    expect(url).toMatch(/\/wa\/inbox-templates\?audience=team$/)
    expect(init).toMatchObject({ headers: { authorization: 'Bearer svc-token' }, cache: 'no-store' })
    expect(await listTemplates('ecom')).toEqual({ provider: 'meta', templates: LISTS.ecom })
    expect(net.resilientFetch.mock.calls[1][1]).toMatch(/audience=ecom$/)
  })

  it('an answer without a list is an empty list', async () => {
    net.resilientFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ templates: 'none' }) })
    expect(await listTemplates('ecom')).toEqual({ provider: null, templates: [] })
  })

  it('messaging-service down or refusing: TemplatesUnavailable', async () => {
    net.resilientFetch.mockRejectedValueOnce(new Error('connect refused'))
    await expect(listTemplates('ecom')).rejects.toBeInstanceOf(TemplatesUnavailable)
    net.resilientFetch.mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({ error: 'upstream' }) })
    await expect(listTemplates('ecom')).rejects.toThrow('upstream')
    net.resilientFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => {
        throw new Error('not json')
      },
    })
    await expect(listTemplates('ecom')).rejects.toThrow('503')
  })
})

describe('prepareTemplate', () => {
  it('refuses one not in the list, not approved, or with a file header', () => {
    expect(prepareTemplate(undefined, {}, true)).toEqual({ ok: false, code: 'template_unavailable' })
    expect(prepareTemplate(DRAFT, {}, true)).toEqual({ ok: false, code: 'template_not_approved' })
    expect(prepareTemplate(INVOICE, {}, true)).toEqual({ ok: false, code: 'template_header' })
  })

  it('a marketing template needs their agreement to marketing', () => {
    expect(prepareTemplate(OFFER, { 1: 'Test Owner' }, false)).toEqual({ ok: false, code: 'marketing_consent' })
    expect(prepareTemplate({ ...OFFER, category: 'marketing' }, { 1: 'Test Owner' }, false)).toEqual({ ok: false, code: 'marketing_consent' })
    expect(prepareTemplate(OFFER, { 1: 'Test Owner' }, true)).toEqual({ ok: true, send: { slug: 'promo/offer', variables: { 1: 'Test Owner' }, text: 'A new offer for Test Owner.' } })
    expect(prepareTemplate(HELLO, { 1: 'Test Owner' }, false).ok).toBe(true)
  })

  it('every variable is needed, flattened to one line and cut at 1000; other fields are dropped', () => {
    expect(prepareTemplate(HELLO, {}, false)).toEqual({ ok: false, code: 'template_fields' })
    expect(prepareTemplate(HELLO, { 1: ' \n\t ' }, false)).toEqual({ ok: false, code: 'template_fields' })
    expect(prepareTemplate(HELLO, { 1: '  Line one\nLine two\t end      gap ', extra: 'dropped' }, false)).toEqual({
      ok: true,
      send: { slug: 'support/hello', variables: { 1: 'Line one Line two  end   gap' }, text: 'Hi Line one Line two  end   gap, thanks for your interest.' },
    })
    const long = prepareTemplate(HELLO, { 1: 'z'.repeat(1200) }, false)
    expect(long.ok && long.send.variables['1']).toBe('z'.repeat(1000))
  })

  it('a placeholder without a variable stays as written', () => {
    expect(prepareTemplate({ ...HELLO, body: 'Hi {{ 1 }} and {{2}}' }, { 1: 'Test Owner' }, false)).toMatchObject({ ok: true, send: { text: 'Hi Test Owner and {{2}}' } })
  })
})

describe('sendOwnerTemplate', () => {
  it('not found, or no number to send to', async () => {
    store.getConversationRow.mockResolvedValueOnce(null)
    expect(await sendOwnerTemplate(CONV, author, SEND)).toEqual({ ok: false, code: 'not_found' })
    store.getConversationRow.mockResolvedValueOnce({ id: CONV, contact_phone: null })
    expect(await sendOwnerTemplate(CONV, author, SEND)).toEqual({ ok: false, code: 'no_phone' })
    store.getConversationRow.mockResolvedValueOnce({ id: CONV, contact_phone: '12' })
    expect(await sendOwnerTemplate(CONV, author, SEND)).toEqual({ ok: false, code: 'no_phone' })
    expect(store.addTeamMessage).not.toHaveBeenCalled()
  })

  it('outside production it is stored through capture and nothing leaves', async () => {
    cap.captureMode.mockReturnValue(true)
    const r = await sendOwnerTemplate(CONV, author, SEND)
    expect(store.addTeamMessage).toHaveBeenCalledWith({ conversationId: CONV, channel: 'whatsapp', kind: 'message', body: SEND.text, authorId: author.id, authorName: 'Test Member' })
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'sent', { provider: 'capture' })
    expect(tpl.sendByTemplate).not.toHaveBeenCalled()
    expect(store.markAwaitingOwner).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, message: { id: 'om-1' } })
  })

  it('live: the template from the ecom number, settled with the provider id, then it waits for the owner', async () => {
    const r = await sendOwnerTemplate(CONV, author, SEND)
    expect(tpl.sendByTemplate).toHaveBeenCalledWith({ channel: 'whatsapp', slug: 'support/hello', to: '+15555550123', variables: { 1: 'Test Owner' }, audience: 'ecom' })
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'sent', { provider: 'whatsapp-template', providerMessageId: 'wamid.tpl', error: null })
    expect(store.markAwaitingOwner).toHaveBeenCalledWith(CONV)
    expect(r).toMatchObject({ ok: true, message: { status: 'sent' } })
  })

  it.each([
    [{ status: 'failed', code: 'template_paused', error: 'Paused' }, 'template_paused'],
    [{ status: 'skipped', error: 'channel_disabled' }, 'channel_disabled'],
    [{ status: 'failed' }, 'template_failed'],
  ])('a refused send is stored as failed with the reason (%#)', async (res, error) => {
    tpl.sendByTemplate.mockResolvedValue(res)
    const r = await sendOwnerTemplate(CONV, author, SEND)
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'failed', { provider: 'whatsapp-template', providerMessageId: null, error })
    expect(store.markAwaitingOwner).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, message: { status: 'failed' } })
  })

  it('a send that throws is stored as failed', async () => {
    tpl.sendByTemplate.mockRejectedValue(new Error('provider down'))
    const r = await sendOwnerTemplate(CONV, author, SEND)
    expect(store.setMessageStatus).toHaveBeenCalledWith('om-1', 'failed', { provider: 'whatsapp-template', error: 'provider down' })
    expect(r).toMatchObject({ ok: true, message: { status: 'failed', error: 'provider down' } })
  })
})

describe('sendPersonTemplate', () => {
  it('refused before any lookup when WhatsApp cannot take it', async () => {
    const input = { slug: 'support/hello', variables: { 1: 'Test Owner' } }
    expect(await sendPersonTemplate(person({ reachable: false, refusal: 'opted_out', number: 'team' }), input, author)).toEqual({ ok: false, code: 'opted_out' })
    expect(await sendPersonTemplate(person(null), input, author)).toEqual({ ok: false, code: 'no_phone' })
    expect(await sendPersonTemplate(person({ number: null }), input, author)).toEqual({ ok: false, code: 'no_phone' })
    expect(net.resilientFetch).not.toHaveBeenCalled()
  })

  it('only the approved templates of the number it leaves from', async () => {
    expect(await sendPersonTemplate(person({ number: 'ecom' }), { slug: 'team/intro', variables: { 1: 'Test Owner' } }, author)).toEqual({ ok: false, code: 'template_unavailable' })
    expect(net.resilientFetch.mock.calls[0][1]).toMatch(/audience=ecom$/)
    expect(await sendPersonTemplate(person({ number: 'ecom' }), { slug: 'support/draft', variables: {} }, author)).toEqual({ ok: false, code: 'template_not_approved' })
    const r = await sendPersonTemplate(person({ number: 'team' }), { slug: 'team/intro', variables: { 1: 'Test Owner' } }, author)
    expect(net.resilientFetch.mock.calls[2][1]).toMatch(/audience=team$/)
    expect(tpl.sendByTemplate).toHaveBeenCalledTimes(1)
    expect(tpl.sendByTemplate).toHaveBeenCalledWith({ channel: 'whatsapp', slug: 'team/intro', to: '+15555550188', variables: { 1: 'Test Owner' }, audience: 'team' })
    expect(team.settleMessage).toHaveBeenCalledWith('tm-1', { status: 'sent', provider: 'whatsapp-template', providerMessageId: 'wamid.tpl' })
    expect(r).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT }, message: { id: 'tm-1', number: 'team' } })
  })

  it('marketing needs their agreement; header templates and missing fields are refused; nothing is stored', async () => {
    expect(await sendPersonTemplate(person({ number: 'team' }), { slug: 'promo/offer', variables: { 1: 'Test Owner' } }, author)).toEqual({ ok: false, code: 'marketing_consent' })
    expect(await sendPersonTemplate(person({ number: 'ecom' }), { slug: 'support/invoice', variables: {} }, author)).toEqual({ ok: false, code: 'template_header' })
    expect(await sendPersonTemplate(person({ number: 'ecom' }), { slug: 'support/hello', variables: {} }, author)).toEqual({ ok: false, code: 'template_fields' })
    expect(tpl.sendByTemplate).not.toHaveBeenCalled()
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(store.addTeamMessage).not.toHaveBeenCalled()
    const r = await sendPersonTemplate(person({ number: 'team', marketing: true }), { slug: 'promo/offer', variables: { 1: 'Test Owner' } }, author)
    expect(r).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT } })
    expect(team.insertMessage).toHaveBeenCalledWith({ conversationId: CHAT, direction: 'out', kind: 'template', templateSlug: 'promo/offer', body: 'A new offer for Test Owner.', status: 'queued', authorId: author.id, authorName: 'Test Member' })
  })

  it('Team number outside production: stored as captured, nothing leaves', async () => {
    cap.captureMode.mockReturnValue(true)
    const r = await sendPersonTemplate(person({ number: 'team' }), { slug: 'support/hello', variables: { 1: 'Test Owner' } }, author)
    expect(team.settleMessage).toHaveBeenCalledWith('tm-1', { status: 'captured', provider: 'capture' })
    expect(tpl.sendByTemplate).not.toHaveBeenCalled()
    expect(wa.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(r).toEqual({
      ok: true,
      target: { kind: 'team', id: CHAT },
      message: { id: 'tm-1', at: '2026-12-20T11:00:00.000Z', channel: 'whatsapp', number: 'team', team: expect.objectContaining({ status: 'captured', templateSlug: 'support/hello' }) },
    })
  })

  it('a lead who agreed, as a member confirms: saved once the template is good, then sent; an opt-out stays closed', async () => {
    const quiet = (refusal = 'no_consent') => person({ number: 'team', reachable: false, refusal })
    const hello = { slug: 'support/hello', variables: { 1: 'Test Owner' } }
    expect(await sendPersonTemplate(quiet(), hello, author)).toEqual({ ok: false, code: 'no_consent' })
    expect(await sendPersonTemplate(quiet('opted_out'), { ...hello, consent: true }, author)).toEqual({ ok: false, code: 'opted_out' })
    expect(await sendPersonTemplate(quiet(), { ...hello, variables: {}, consent: true }, author)).toEqual({ ok: false, code: 'template_fields' })
    expect(team.recordConsent).not.toHaveBeenCalled()
    expect(await sendPersonTemplate(quiet(), { ...hello, consent: true }, author)).toMatchObject({ ok: true, target: { kind: 'team', id: CHAT } })
    expect(team.recordConsent).toHaveBeenCalledWith(CHAT, author.id)
  })

  it('the Team chat is checked again on send', async () => {
    team.getConversationRow.mockResolvedValue(chatRow({ opted_out_at: '2026-12-20T09:30:00.000Z' }))
    expect(await sendPersonTemplate(person({ number: 'team' }), { slug: 'support/hello', variables: { 1: 'Test Owner' } }, author)).toEqual({ ok: false, code: 'opted_out' })
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(tpl.sendByTemplate).not.toHaveBeenCalled()
  })

  it('the ecom number writes into their owner conversation; with none there is no number to use', async () => {
    const r = await sendPersonTemplate(person({ number: 'ecom' }), { slug: 'support/hello', variables: { 1: 'Test Owner' } }, author)
    expect(tpl.sendByTemplate).toHaveBeenCalledWith(expect.objectContaining({ to: '+15555550123', audience: 'ecom' }))
    expect(team.insertMessage).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, target: { kind: 'owner', id: CONV }, message: { id: 'om-1', channel: 'whatsapp', number: 'ecom' } })
    expect(await sendPersonTemplate(person({ number: 'ecom' }, { owner: null }), { slug: 'support/hello', variables: { 1: 'Test Owner' } }, author)).toEqual({ ok: false, code: 'no_phone' })
  })
})
