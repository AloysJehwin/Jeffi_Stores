import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fakeDb, CONTACT, type FakeDb } from './wa-fake-db'

const h = vi.hoisted(() => ({ db: null as any, sendByTemplate: vi.fn(), sendWhatsAppDirect: vi.fn(), sendSupportReply: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.db.pool }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: h.sendByTemplate }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: h.sendWhatsAppDirect, sendSupportReplyWhatsApp: h.sendSupportReply }))
vi.mock('@controller/lib/team-whatsapp/timeline', () => import('./team-timeline-stub'))

import { sendOutreachTemplate, sendOutreachText, waAudience } from '@controller/lib/outreach/whatsapp'

let db: FakeDb
const NOW = new Date('2026-12-02T06:00:00Z')
const OPEN = new Date(NOW.getTime() + 3600_000).toISOString()
const OWNER = { ...CONTACT, program: 'owners', kind: 'owner', business_name: 'Asha Saris', owner_name: 'Asha', tenant_id: 't1', owner_id: 'o1', status: 'new', wa_window_expires_at: OPEN }

beforeEach(() => {
  vi.clearAllMocks()
  db = fakeDb()
  h.db = db
  db.contact = { ...OWNER }
  h.sendWhatsAppDirect.mockResolvedValue('SMx')
  h.sendSupportReply.mockResolvedValue(true)
  vi.stubEnv('OUTREACH_TEST_MODE', '0')
})
afterEach(() => vi.unstubAllEnvs())

describe('which number sends', () => {
  it('an owner is reached on the ecom number, everyone else on the customer number', () => {
    expect(waAudience({ kind: 'owner' })).toBe('ecom')
    expect(waAudience({ kind: 'lead' })).toBe('customer')
    expect(waAudience({ kind: 'shopper' })).toBe('customer')
    expect(waAudience({})).toBe('customer')
  })
})

describe('sendOutreachText to an owner', () => {
  it("inside the 24h window goes out on the platform's ecom sender, never a store's customer number", async () => {
    const r = await sendOutreachText(OWNER.id, 'Your wallet is low', { actor: 'outreach:agent' }, NOW)
    expect(r).toMatchObject({ ok: true, mode: 'sent' })
    expect(h.sendWhatsAppDirect).toHaveBeenCalledWith({ phone: '+919876543210', text: 'Your wallet is low', kind: 'outreach', audience: 'ecom' })
    expect(h.sendSupportReply).not.toHaveBeenCalled()
    expect(db.messages.at(-1)).toMatchObject({ direction: 'out', template_slug: null, status: 'sent' })
  })

  it('outside the window goes as the approved support template on the ecom sender, the way owner-support replies do', async () => {
    db.contact = { ...OWNER, wa_window_expires_at: null }
    const r = await sendOutreachText(OWNER.id, 'Your trial ends in 3 days', { actor: 'outreach:agent' }, NOW)
    expect(r).toMatchObject({ ok: true, mode: 'sent' })
    expect(h.sendSupportReply).toHaveBeenCalledWith({ phone: '+919876543210', message: 'Your trial ends in 3 days', audience: 'ecom', requireUtility: true, onRefused: expect.any(Function) })
    expect(h.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(db.messages.at(-1)).toMatchObject({ template_slug: 'support/reply', status: 'sent' })
    expect(db.events.find(e => e.kind === 'whatsapp_out')?.data).toMatchObject({ via: 'template', audience: 'owner' })
  })

  it('a failed template send reports failed and records it', async () => {
    db.contact = { ...OWNER, wa_window_expires_at: null }
    h.sendSupportReply.mockResolvedValue(false)
    expect(await sendOutreachText(OWNER.id, 'hi', {}, NOW)).toMatchObject({ ok: false, reason: 'failed' })
    expect(db.messages.at(-1)?.status).toBe('failed')
  })

  it('capture mode captures an owner message like any other and sends nothing', async () => {
    vi.stubEnv('OUTREACH_TEST_MODE', '1')
    const r = await sendOutreachText(OWNER.id, 'Your wallet is low', { actor: 'outreach:agent' }, NOW)
    expect(r).toMatchObject({ ok: true, mode: 'captured' })
    expect(h.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(h.sendSupportReply).not.toHaveBeenCalled()
    expect(db.messages.at(-1)).toMatchObject({ status: 'captured' })
    expect(db.events.find(e => e.kind === 'whatsapp_out')?.data).toMatchObject({ mode: 'captured', audience: 'owner' })
  })

  it('the guards hold for an owner: opted out, suppressed and no recorded consent send nothing', async () => {
    db.contact = { ...OWNER, opted_out_at: '2026-12-01T00:00:00Z' }
    expect(await sendOutreachText(OWNER.id, 'x', {}, NOW)).toEqual({ ok: false, reason: 'opted_out' })
    db.contact = { ...OWNER }
    db.suppressed.add(OWNER.phone)
    expect(await sendOutreachText(OWNER.id, 'x', {}, NOW)).toEqual({ ok: false, reason: 'suppressed' })
    db.suppressed.clear()
    db.contact = { ...OWNER, consent_whatsapp_at: null }
    expect(await sendOutreachText(OWNER.id, 'x', {}, NOW)).toEqual({ ok: false, reason: 'no_consent' })
    expect(h.sendWhatsAppDirect).not.toHaveBeenCalled()
    expect(h.sendSupportReply).not.toHaveBeenCalled()
  })

  it('the one STOP confirmation needs the open window: it never goes out as a template', async () => {
    db.contact = { ...OWNER, wa_window_expires_at: null }
    expect(await sendOutreachText(OWNER.id, 'You are unsubscribed', { optOutConfirmation: true }, NOW)).toEqual({ ok: false, reason: 'window_closed' })
    expect(h.sendSupportReply).not.toHaveBeenCalled()
  })

  it('a lead keeps the customer number and the window rule', async () => {
    db.contact = { ...CONTACT, wa_window_expires_at: OPEN }
    await sendOutreachText(CONTACT.id, 'hello', {}, NOW)
    expect(h.sendWhatsAppDirect).toHaveBeenCalledWith(expect.objectContaining({ audience: 'customer' }))
    db.contact = { ...CONTACT, wa_window_expires_at: null }
    expect(await sendOutreachText(CONTACT.id, 'hello', {}, NOW)).toEqual({ ok: false, reason: 'window_closed' })
  })
})

describe('sendOutreachTemplate to an owner', () => {
  it('refuses: the outreach templates are for Showcase leads', async () => {
    const r = await sendOutreachTemplate(OWNER.id, { template: 'trial_ending', url: 'https://x.test/y' }, NOW)
    expect(r).toEqual({ ok: false, reason: 'invalid_input' })
    expect(h.sendByTemplate).not.toHaveBeenCalled()
  })
})
