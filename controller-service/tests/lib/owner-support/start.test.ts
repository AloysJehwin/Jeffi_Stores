import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: db.query }) }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(), PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@/lib/messaging/library', () => ({ messagingTenant: vi.fn(), serviceToken: vi.fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ captureMode: vi.fn() }))
const sup = vi.hoisted(() => ({ isSuppressed: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/suppress', () => sup)
const deliver = vi.hoisted(() => ({ sendTemplate: vi.fn<(...a: any[]) => any>(), addNote: vi.fn(), sendText: vi.fn() }))
vi.mock('@controller/lib/team-whatsapp/deliver', () => deliver)
// Real blockOf, phoneOf and recordConsent (its UPDATE reaches db.query).
const team = vi.hoisted(() => ({
  hasTeamNumber: vi.fn<(...a: any[]) => any>(),
  updateConversation: vi.fn<(...a: any[]) => any>(),
  upsertConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/team-whatsapp/store')>()), ...team }))
const inbox = vi.hoisted(() => ({ anchorsFor: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const service = vi.hoisted(() => ({ postTeamMessage: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/service', () => service)
const store = vi.hoisted(() => ({
  findOwnerByPhone: vi.fn<(...a: any[]) => any>(),
  openConversation: vi.fn<(...a: any[]) => any>(),
  linkOwner: vi.fn(),
  addTeamMessage: vi.fn(),
  getConversationRow: vi.fn(),
  markAwaitingOwner: vi.fn(),
  setMessageStatus: vi.fn(),
  CAPTURE_PROVIDER: 'capture',
  TEMPLATE_PROVIDER: 'whatsapp-template',
}))
vi.mock('@controller/lib/owner-support/store', () => store)
// The real prepareTemplate checks the template; the list and the ecom send are mocked.
const tpl = vi.hoisted(() => ({ listTemplates: vi.fn<(...a: any[]) => any>(), sendOwnerTemplate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/templates', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/owner-support/templates')>()), ...tpl }))

import { searchStartTargets, startConversation, type StartInput, type TemplateInput } from '@controller/lib/owner-support/start'
import type { TemplateOption } from '@/lib/support/inbox-types'

const MEMBER = '44444444-4444-4444-8444-444444444444'
const OWNER = '77777777-7777-4777-8777-777777777777'
const OWNER2 = '78888888-8888-4888-8888-888888888888'
const TENANT = '55555555-5555-4555-8555-555555555555'
const LEAD = '88888888-8888-4888-8888-888888888888'
const LEAD2 = '89999999-9999-4999-8999-999999999999'
const CONV = '11111111-1111-4111-8111-111111111111'
const CHAT = '21111111-1111-4111-8111-111111111111'
const author = { id: MEMBER, name: 'Test Member' }

const HELLO: TemplateOption = { slug: 'support/hello', name: 'Support hello', body: 'Hi {{1}}, thanks for your interest.', variables: ['1'], category: 'UTILITY', header: null, approved: true }
const OFFER: TemplateOption = { slug: 'promo/offer', name: 'Offer', body: 'A new offer for {{1}}.', variables: ['1'], category: 'MARKETING', header: null, approved: true }
const hello = { slug: 'support/hello', variables: { 1: 'Test Owner' } }
const HELLO_SEND = { slug: 'support/hello', variables: { 1: 'Test Owner' }, text: 'Hi Test Owner, thanks for your interest.' }

const OWNER_ROW = { id: OWNER, name: 'Test Owner', email: 'owner@example.test', mobile: '+15555550123', tenant_id: TENANT }
const LEAD_ROW = { id: LEAD, phone: '+15555550188', name: 'Lead Person', contact_status: 'contacted', consent_whatsapp_at: null, opted_out_at: null, suppressed: false, last_inbound_at: null, consent_at: null }
const OWNER_MSG = { id: 'om-1', channel: 'whatsapp', body: HELLO_SEND.text, status: 'sent', createdAt: '2026-12-20T10:00:00.000Z' }
const EMAIL_MSG = { id: 'om-2', channel: 'email', body: 'Hello', status: 'sent', createdAt: '2026-12-20T10:05:00.000Z' }
const TEAM_MSG = { id: 'tm-1', kind: 'template', templateSlug: 'support/hello', body: HELLO_SEND.text, status: 'sent', createdAt: '2026-12-20T11:00:00.000Z' }

const typed = (): StartInput => ({ to: { kind: 'phone', phone: '+15555550188', name: 'Lead Person', consent: true }, channel: 'whatsapp', template: hello })
const toLead = (template: TemplateInput = hello): StartInput => ({ to: { kind: 'lead', id: LEAD }, channel: 'whatsapp', template })
const toOwner = (template: TemplateInput = hello): StartInput => ({ to: { kind: 'owner', id: OWNER }, channel: 'whatsapp', template })

let rows: { owners: unknown[]; leads: unknown[]; owner: unknown; lead: unknown; chat: unknown }
const call = (part: string) => db.query.mock.calls.find(c => String(c[0]).includes(part))
const consentKept = () => db.query.mock.calls.some(c => String(c[0]).includes('consent_by'))

beforeEach(() => {
  vi.clearAllMocks()
  rows = { owners: [], leads: [], owner: OWNER_ROW, lead: null, chat: null }
  db.query.mockReset()
  db.query.mockImplementation(async (sql: string) => {
    if (sql.includes('ORDER BY o.name NULLS LAST')) return { rows: rows.owners }
    if (sql.includes('ORDER BY oc.business_name NULLS LAST')) return { rows: rows.leads }
    if (sql.includes('WHERE o.id = $1')) return { rows: rows.owner ? [rows.owner] : [] }
    if (sql.includes('FROM outreach_contacts oc')) return { rows: rows.lead ? [rows.lead] : [] }
    if (sql.includes('SELECT last_inbound_at, consent_at FROM team_wa_conversations')) return { rows: rows.chat ? [rows.chat] : [] }
    return { rows: [] }
  })
  sup.isSuppressed.mockResolvedValue(false)
  team.hasTeamNumber.mockResolvedValue(true)
  team.upsertConversation.mockResolvedValue({ id: CHAT, status: 'open' })
  team.updateConversation.mockResolvedValue({ id: CHAT })
  inbox.anchorsFor.mockResolvedValue(new Map())
  store.findOwnerByPhone.mockResolvedValue(null)
  store.openConversation.mockResolvedValue({ id: CONV })
  service.postTeamMessage.mockResolvedValue({ message: EMAIL_MSG, conversation: { id: CONV } })
  tpl.listTemplates.mockResolvedValue({ provider: 'meta', templates: [HELLO, OFFER] })
  tpl.sendOwnerTemplate.mockResolvedValue({ ok: true, message: OWNER_MSG })
  deliver.sendTemplate.mockResolvedValue({ ok: true, message: TEAM_MSG })
})

describe('startConversation: owners', () => {
  it('an owner from the list: a template from the ecom number into their conversation', async () => {
    const r = await startConversation(toOwner(), author)
    expect(call('WHERE o.id = $1')![1]).toEqual([OWNER])
    expect(tpl.listTemplates).toHaveBeenCalledWith('ecom')
    expect(store.openConversation).toHaveBeenCalledWith({ ownerId: OWNER, tenantId: TENANT, channel: 'whatsapp', contactName: 'Test Owner', contactPhone: '+15555550123' })
    expect(tpl.sendOwnerTemplate).toHaveBeenCalledWith(CONV, author, HELLO_SEND)
    expect(r).toEqual({ ok: true, id: CONV, kind: 'owner', message: { id: 'om-1', at: OWNER_MSG.createdAt, channel: 'whatsapp', number: 'ecom', owner: OWNER_MSG }, consentRecorded: false })
    expect(team.upsertConversation).not.toHaveBeenCalled()
    expect(deliver.sendTemplate).not.toHaveBeenCalled()
  })

  it('owners get utility templates only; nothing is opened when the template is refused', async () => {
    expect(await startConversation(toOwner({ slug: 'promo/offer', variables: { 1: 'Test Owner' } }), author)).toEqual({ ok: false, code: 'marketing_consent' })
    expect(await startConversation(toOwner({ slug: 'support/missing', variables: {} }), author)).toEqual({ ok: false, code: 'template_unavailable' })
    expect(await startConversation(toOwner({ slug: 'support/hello', variables: {} }), author)).toEqual({ ok: false, code: 'template_fields' })
    expect(store.openConversation).not.toHaveBeenCalled()
    expect(tpl.sendOwnerTemplate).not.toHaveBeenCalled()
  })

  it('an unknown owner, or one with no mobile, is refused before any template is read', async () => {
    rows.owner = null
    expect(await startConversation(toOwner(), author)).toEqual({ ok: false, code: 'not_found' })
    rows.owner = { ...OWNER_ROW, mobile: null }
    expect(await startConversation(toOwner(), author)).toEqual({ ok: false, code: 'no_phone' })
    expect(tpl.listTemplates).not.toHaveBeenCalled()
    expect(store.openConversation).not.toHaveBeenCalled()
  })

  it('email: the subject and text open a conversation and go out as its first mail', async () => {
    const r = await startConversation({ to: { kind: 'owner', id: OWNER }, channel: 'email', subject: 'Your store', body: 'Hello' }, author)
    expect(store.openConversation).toHaveBeenCalledWith({ ownerId: OWNER, tenantId: TENANT, channel: 'email', contactName: 'Test Owner', contactEmail: 'owner@example.test', subject: 'Your store' })
    expect(service.postTeamMessage).toHaveBeenCalledWith({ conversationId: CONV, channel: 'email', kind: 'message', body: 'Hello', authorId: MEMBER, authorName: 'Test Member', subject: 'Your store' })
    expect(tpl.listTemplates).not.toHaveBeenCalled()
    expect(r).toEqual({ ok: true, id: CONV, kind: 'owner', message: { id: 'om-2', at: EMAIL_MSG.createdAt, channel: 'email', number: null, owner: EMAIL_MSG }, consentRecorded: false })
  })

  it('email to an owner with no address, or one not found, is refused; a lost conversation is not found', async () => {
    const mail: StartInput = { to: { kind: 'owner', id: OWNER }, channel: 'email', subject: 'Your store', body: 'Hello' }
    rows.owner = { ...OWNER_ROW, email: null }
    expect(await startConversation(mail, author)).toEqual({ ok: false, code: 'no_email' })
    rows.owner = null
    expect(await startConversation(mail, author)).toEqual({ ok: false, code: 'not_found' })
    expect(store.openConversation).not.toHaveBeenCalled()
    rows.owner = OWNER_ROW
    service.postTeamMessage.mockResolvedValue(null)
    expect(await startConversation(mail, author)).toEqual({ ok: false, code: 'not_found' })
  })
})

describe('startConversation: a typed number', () => {
  it('a number that is not a phone is refused before anything is looked up', async () => {
    expect(await startConversation({ to: { kind: 'phone', phone: '12', name: null, consent: true }, channel: 'whatsapp', template: hello }, author)).toEqual({ ok: false, code: 'bad_phone' })
    expect(await startConversation({ to: { kind: 'phone', phone: 'not a number', name: null, consent: true }, channel: 'whatsapp', template: hello }, author)).toEqual({ ok: false, code: 'bad_phone' })
    expect(store.findOwnerByPhone).not.toHaveBeenCalled()
    expect(db.query).not.toHaveBeenCalled()
  })

  it('the number of an owner goes the owner path from the number typed; no consent is kept for it', async () => {
    store.findOwnerByPhone.mockResolvedValue({ ownerId: OWNER, tenantId: TENANT, name: 'Test Owner', email: 'owner@example.test' })
    rows.owner = { ...OWNER_ROW, mobile: '+15555550199' }
    const r = await startConversation({ to: { kind: 'phone', phone: ' +1 555 555 0123 ', name: null, consent: true }, channel: 'whatsapp', template: hello }, author)
    expect(store.findOwnerByPhone).toHaveBeenCalledWith('+15555550123')
    expect(store.openConversation).toHaveBeenCalledWith({ ownerId: OWNER, tenantId: TENANT, channel: 'whatsapp', contactName: 'Test Owner', contactPhone: '+15555550123' })
    expect(tpl.listTemplates).toHaveBeenCalledWith('ecom')
    expect(r).toMatchObject({ ok: true, id: CONV, kind: 'owner', consentRecorded: false })
    expect(team.upsertConversation).not.toHaveBeenCalled()
    expect(consentKept()).toBe(false)
  })

  it('anyone else gets a Team chat, with the confirmation of the member kept (who, and when by the database) before it is sent', async () => {
    const r = await startConversation(typed(), author)
    expect(store.findOwnerByPhone).toHaveBeenCalledWith('+15555550188')
    const lead = call('FROM outreach_contacts oc')!
    expect(lead[0]).toContain('WHERE oc.phone = $1')
    expect(lead[1]).toEqual(['+15555550188'])
    expect(tpl.listTemplates).toHaveBeenCalledWith('team')
    expect(team.upsertConversation).toHaveBeenCalledWith({ phone: '+15555550188', contact: null, profileName: 'Lead Person' })
    const consent = call('consent_by')!
    expect(consent[0]).toContain('consent_at = COALESCE(consent_at, now())')
    expect(consent[0]).toContain('consent_by = COALESCE(consent_by, $2::uuid)')
    expect(consent[1]).toEqual([CHAT, MEMBER])
    expect(deliver.sendTemplate).toHaveBeenCalledWith(CHAT, author, HELLO_SEND)
    expect(db.query.mock.invocationCallOrder[db.query.mock.calls.indexOf(consent)]).toBeLessThan(deliver.sendTemplate.mock.invocationCallOrder[0])
    expect(r).toEqual({ ok: true, id: CHAT, kind: 'team', message: { id: 'tm-1', at: TEAM_MSG.createdAt, channel: 'whatsapp', number: 'team', team: TEAM_MSG }, consentRecorded: true })
  })

  it('the number of a known lead: the confirmation stands in for their missing consent and the chat is linked to them', async () => {
    rows.lead = LEAD_ROW
    const r = await startConversation(typed(), author)
    expect(team.upsertConversation).toHaveBeenCalledWith({ phone: '+15555550188', contact: { id: LEAD, name: 'Lead Person' }, profileName: 'Lead Person' })
    expect(call('SELECT last_inbound_at, consent_at FROM team_wa_conversations')).toBeUndefined()
    expect(r).toMatchObject({ ok: true, kind: 'team', consentRecorded: true })
  })

  it('the do-not-contact list and a missing Team number refuse it; nothing is created or kept', async () => {
    sup.isSuppressed.mockResolvedValue(true)
    expect(await startConversation(typed(), author)).toEqual({ ok: false, code: 'suppressed' })
    expect(sup.isSuppressed).toHaveBeenCalledWith('+15555550188')
    sup.isSuppressed.mockResolvedValue(false)
    team.hasTeamNumber.mockResolvedValue(false)
    expect(await startConversation(typed(), author)).toEqual({ ok: false, code: 'no_number' })
    expect(team.upsertConversation).not.toHaveBeenCalled()
    expect(deliver.sendTemplate).not.toHaveBeenCalled()
    expect(consentKept()).toBe(false)
  })
})

describe('startConversation: leads', () => {
  it('a lead from the list goes from the Team number; no consent is recorded and a resolved chat opens again', async () => {
    rows.lead = { ...LEAD_ROW, consent_whatsapp_at: '2026-12-01T00:00:00.000Z' }
    team.upsertConversation.mockResolvedValue({ id: CHAT, status: 'resolved' })
    const r = await startConversation(toLead({ slug: 'promo/offer', variables: { 1: 'Lead Person' } }), author)
    const lead = call('FROM outreach_contacts oc')!
    expect(lead[0]).toContain('WHERE oc.id = $1')
    expect(lead[1]).toEqual([LEAD])
    expect(team.upsertConversation).toHaveBeenCalledWith({ phone: '+15555550188', contact: { id: LEAD, name: 'Lead Person' }, profileName: null })
    expect(team.updateConversation).toHaveBeenCalledWith(CHAT, { status: 'open' })
    expect(deliver.sendTemplate).toHaveBeenCalledWith(CHAT, author, { slug: 'promo/offer', variables: { 1: 'Lead Person' }, text: 'A new offer for Lead Person.' })
    expect(consentKept()).toBe(false)
    expect(store.openConversation).not.toHaveBeenCalled()
    expect(r).toMatchObject({ ok: true, id: CHAT, kind: 'team', consentRecorded: false })
  })

  it('a lead who never agreed and never wrote is refused; once they have written it may go (utility only)', async () => {
    rows.lead = LEAD_ROW
    expect(await startConversation(toLead(), author)).toEqual({ ok: false, code: 'no_consent' })
    expect(call('SELECT last_inbound_at, consent_at FROM team_wa_conversations')![1]).toEqual(['+15555550188'])
    expect(tpl.listTemplates).not.toHaveBeenCalled()
    expect(team.upsertConversation).not.toHaveBeenCalled()
    rows.chat = { last_inbound_at: '2026-12-20T09:00:00.000Z', consent_at: null }
    expect(await startConversation(toLead({ slug: 'promo/offer', variables: { 1: 'Lead Person' } }), author)).toEqual({ ok: false, code: 'marketing_consent' })
    expect(await startConversation(toLead(), author)).toMatchObject({ ok: true, kind: 'team', consentRecorded: false })
    expect(team.updateConversation).not.toHaveBeenCalled()
  })

  it('a lead who never agreed on file goes out once a member confirms it, with their name', async () => {
    rows.lead = LEAD_ROW
    const r = await startConversation({ to: { kind: 'lead', id: LEAD, consent: true }, channel: 'whatsapp', template: hello }, author)
    expect(r).toMatchObject({ ok: true, id: CHAT, kind: 'team', consentRecorded: true })
    expect(consentKept()).toBe(true)
    rows.lead = { ...LEAD_ROW, contact_status: 'opted_out' }
    expect(await startConversation({ to: { kind: 'lead', id: LEAD, consent: true }, channel: 'whatsapp', template: hello }, author)).toEqual({ ok: false, code: 'opted_out' })
  })

  it.each([
    ['opted out', { opted_out_at: '2026-12-20T09:30:00.000Z' }, 'opted_out'],
    ['marked opted out', { contact_status: 'opted_out' }, 'opted_out'],
    ['suppressed', { suppressed: true }, 'suppressed'],
    ['marked suppressed', { contact_status: 'suppressed' }, 'suppressed'],
  ])('a lead %s is refused and nothing is created', async (_label, over, code) => {
    rows.lead = { ...LEAD_ROW, consent_whatsapp_at: '2026-12-01T00:00:00.000Z', ...over }
    expect(await startConversation(toLead(), author)).toEqual({ ok: false, code })
    expect(team.upsertConversation).not.toHaveBeenCalled()
    expect(deliver.sendTemplate).not.toHaveBeenCalled()
  })

  it('a lead not found or without a phone is refused', async () => {
    expect(await startConversation(toLead(), author)).toEqual({ ok: false, code: 'not_found' })
    rows.lead = { ...LEAD_ROW, phone: null }
    expect(await startConversation(toLead(), author)).toEqual({ ok: false, code: 'no_phone' })
    expect(team.hasTeamNumber).not.toHaveBeenCalled()
  })

  it('a refusal from the Team send comes back as it is', async () => {
    rows.lead = { ...LEAD_ROW, consent_whatsapp_at: '2026-12-01T00:00:00.000Z' }
    deliver.sendTemplate.mockResolvedValue({ ok: false, code: 'suppressed' })
    expect(await startConversation(toLead(), author)).toEqual({ ok: false, code: 'suppressed' })
  })
})

describe('searchStartTargets', () => {
  it('needs two characters', async () => {
    expect(await searchStartTargets(' a ')).toEqual([])
    expect(db.query).not.toHaveBeenCalled()
    expect(inbox.anchorsFor).not.toHaveBeenCalled()
  })

  it('owners and leads by text and, from three digits, by number; each with how WhatsApp would go and their open conversation', async () => {
    rows.owners = [
      { id: OWNER, name: 'Test Owner', email: 'owner@example.test', mobile: '+15555550123', tenant_name: 'Test Store' },
      { id: OWNER2, name: null, email: 'second@example.test', mobile: null, tenant_name: null },
    ]
    rows.leads = [
      { ...LEAD_ROW, business_name: 'Lead Business', owner_name: 'Lead Person', consent_whatsapp_at: '2026-12-01T00:00:00.000Z' },
      { ...LEAD_ROW, id: LEAD2, phone: '+15555550177', business_name: 'Quiet Business', owner_name: null, contact_status: 'new' },
    ]
    inbox.anchorsFor.mockResolvedValue(new Map([['o:' + OWNER, CONV], ['p:5555550188', CHAT]]))
    const r = await searchStartTargets('  Test 555 ')
    const owners = call('ORDER BY o.name NULLS LAST')!
    const leads = call('ORDER BY oc.business_name NULLS LAST')!
    expect(owners[1]).toEqual(['%Test 555%', '%555%'])
    expect(owners[0]).toContain("regexp_replace(COALESCE(k.mobile, ''), '\\D', '', 'g') LIKE $2")
    expect(leads[1]).toEqual(['%Test 555%', '%555%'])
    expect(leads[0]).toContain('oc.phone LIKE $2')
    expect(inbox.anchorsFor).toHaveBeenCalledWith(['o:' + OWNER, 'o:' + OWNER2, 'p:5555550188', 'p:5555550177'])
    expect(r).toEqual([
      { kind: 'owner', id: OWNER, name: 'Test Owner', store: 'Test Store', phone: '+15555550123', email: 'owner@example.test', existingId: CONV, whatsapp: { number: 'ecom', refusal: null, marketing: false } },
      { kind: 'owner', id: OWNER2, name: null, store: null, phone: null, email: 'second@example.test', existingId: null, whatsapp: { number: 'ecom', refusal: 'no_phone', marketing: false } },
      { kind: 'lead', id: LEAD, name: 'Lead Person', store: 'Lead Business', phone: '+15555550188', email: null, existingId: CHAT, whatsapp: { number: 'team', refusal: null, marketing: true } },
      { kind: 'lead', id: LEAD2, name: 'Quiet Business', store: 'Quiet Business', phone: '+15555550177', email: null, existingId: null, whatsapp: { number: 'team', refusal: 'no_consent', marketing: false } },
    ])
  })

  it('text alone binds no digits; without a Team number no lead can be written to', async () => {
    rows.leads = [{ ...LEAD_ROW, business_name: 'Lead Business', owner_name: 'Lead Person', consent_whatsapp_at: '2026-12-01T00:00:00.000Z' }]
    team.hasTeamNumber.mockResolvedValue(false)
    const r = await searchStartTargets('Lead')
    expect(call('ORDER BY o.name NULLS LAST')![1]).toEqual(['%Lead%'])
    expect(call('ORDER BY o.name NULLS LAST')![0]).not.toContain('$2')
    expect(call('ORDER BY oc.business_name NULLS LAST')![1]).toEqual(['%Lead%'])
    expect(r).toHaveLength(1)
    expect(r[0].whatsapp).toEqual({ number: 'team', refusal: 'no_number', marketing: true })
  })
})
