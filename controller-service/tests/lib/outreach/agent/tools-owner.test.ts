// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  status: vi.fn(), checklist: vi.fn(), kyb: vi.fn(), wallet: vi.fn(), plans: vi.fn(), link: vi.fn(), ticket: vi.fn(), send: vi.fn(), quota: vi.fn(),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }), getOwnerById: vi.fn(), getTenantOwners: vi.fn(), findOwnerByVerifiedPhone: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn() }) }))
vi.mock('@controller/lib/outreach/owners/state', () => ({
  OWNER_LINK_PAGES: ['dashboard', 'setup', 'kyb', 'wallet', 'plans', 'whatsapp', 'domains', 'support'],
  loadStoreStatus: h.status,
  loadSetupChecklist: h.checklist,
  loadKybStatus: h.kyb,
  loadWalletStatus: h.wallet,
  loadPlanOptions: h.plans,
  ownerLinkFor: h.link,
  raiseOwnerTicket: h.ticket,
}))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ sendOutreachText: h.send }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ sendQuota: h.quota }))
vi.mock('@controller/lib/outreach/agent/tools/common', async () => {
  const { z } = await import('zod')
  return {
    ALL: ['voice', 'whatsapp', 'follow_up'],
    s: (max: number) => z.string().trim().min(1).max(max),
    str: (description: string, maxLength = 500) => ({ type: 'string', description, maxLength }),
    refusal: (code: string) => ({ ok: false, error: code }),
  }
})

import { createOwnerTicket, getKybStatus, getPlanOptions, getSetupChecklist, getStoreStatus, getWalletStatus, OWNER_TOOLS, sendOwnerLink } from '@controller/lib/outreach/agent/tools/owner'
import { HARD_LIMITS } from '@controller/lib/outreach/agent/limits'

const TENANT = '11111111-1111-4111-8111-111111111111'
const OWNER = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-12-02T06:00:00Z')
const PHONE = '+919876543210'

const ctx = (contact: Record<string, unknown> = {}) =>
  ({
    channel: 'whatsapp', actor: 'outreach:agent', job: null, call: null, run: { id: 'r1' }, language: 'en', now: NOW, limits: HARD_LIMITS, scriptVersion: 'x',
    contact: { id: 'k1', kind: 'owner', phone: PHONE, owner_name: 'Asha', owner_id: OWNER, tenant_id: TENANT, ...contact },
  }) as any
const lead = () => ctx({ kind: 'lead', owner_id: null, tenant_id: null })

beforeEach(() => {
  vi.clearAllMocks()
  h.quota.mockResolvedValue(null)
  h.link.mockResolvedValue('https://ecom.jeffistores.in/dashboard?tenant=asha-saris')
  h.send.mockResolvedValue({ ok: true, mode: 'sent', messageId: 'm1', providerMessageId: null })
  h.ticket.mockResolvedValue({ conversationId: 'conv-1', status: 'open' })
})

describe('the owner tools', () => {
  it('are registered as owner-group tools that read, except the link send and the ticket', () => {
    expect(OWNER_TOOLS.map(t => t.name)).toEqual(['getStoreStatus', 'getSetupChecklist', 'getKybStatus', 'getWalletStatus', 'getPlanOptions', 'sendOwnerLink', 'createOwnerTicket'])
    expect(OWNER_TOOLS.every(t => t.group === 'owner')).toBe(true)
    expect(OWNER_TOOLS.filter(t => t.effect === 'read').map(t => t.name)).toEqual(['getStoreStatus', 'getSetupChecklist', 'getKybStatus', 'getWalletStatus', 'getPlanOptions'])
    expect(sendOwnerLink.effect).toBe('send')
    expect(createOwnerTicket.effect).toBe('write')
  })

  it.each([
    ['getStoreStatus', getStoreStatus, {}],
    ['getSetupChecklist', getSetupChecklist, {}],
    ['getKybStatus', getKybStatus, {}],
    ['getWalletStatus', getWalletStatus, {}],
    ['getPlanOptions', getPlanOptions, {}],
    ['sendOwnerLink', sendOwnerLink, { page: 'wallet' }],
    ['createOwnerTicket', createOwnerTicket, { summary: 'needs help' }],
  ] as const)('%s refuses a contact that is not an owner and reads or sends nothing', async (_n, tool, args) => {
    const r = await (tool as any).run(lead(), args)
    expect(r).toEqual({ ok: false, error: 'not_owner_contact' })
    // An owner contact without its store is not one either.
    expect(await (tool as any).run(ctx({ tenant_id: null }), args)).toEqual({ ok: false, error: 'not_owner_contact' })
    for (const f of [h.status, h.checklist, h.kyb, h.wallet, h.plans, h.link, h.ticket, h.send]) expect(f).not.toHaveBeenCalled()
  })

  it('getStoreStatus returns the store facts for the contact\'s own store', async () => {
    const st = { store: { name: 'Asha Saris', status: 'active', plan: 'growth', liveUrl: 'https://asha-saris.jeffistores.in' }, trial: { endsAt: '2026-12-05T00:00:00.000Z', daysLeft: 3 }, setup: { done: 4, total: 9, next: 'Add products' }, whatsappLinked: false, customDomain: { state: 'none', domain: null } }
    h.status.mockResolvedValue(st)
    const r = await getStoreStatus.run(ctx(), {})
    expect(h.status).toHaveBeenCalledWith(TENANT, NOW)
    expect(r).toEqual({ ok: true, data: st })
  })

  it('a reader that cannot load answers unavailable, not an empty success', async () => {
    h.status.mockResolvedValue(null)
    h.checklist.mockResolvedValue(null)
    h.kyb.mockResolvedValue(null)
    h.wallet.mockResolvedValue(null)
    h.plans.mockResolvedValue(null)
    for (const t of [getStoreStatus, getSetupChecklist, getKybStatus, getWalletStatus, getPlanOptions]) expect(await t.run(ctx(), {})).toEqual({ ok: false, error: 'unavailable' })
  })

  it('getKybStatus asks for the owner of this contact, getWalletStatus and getSetupChecklist for its store', async () => {
    h.kyb.mockResolvedValue({ status: 'pending', rejectedBecause: null, missing: [] })
    h.wallet.mockResolvedValue({ balance: 120, minimum: 0, currency: 'INR', unlimited: false, low: true })
    h.checklist.mockResolvedValue({ done: 1, total: 3, left: [] })
    await getKybStatus.run(ctx(), {})
    await getWalletStatus.run(ctx(), {})
    await getSetupChecklist.run(ctx(), {})
    expect(h.kyb).toHaveBeenCalledWith(TENANT, OWNER)
    expect(h.wallet).toHaveBeenCalledWith(TENANT)
    expect(h.checklist).toHaveBeenCalledWith(TENANT)
  })

  it('getPlanOptions hands over exactly what the plans table gave', async () => {
    const plans = [{ slug: 'starter', name: 'Starter', monthlyPriceInr: 499, customDomains: 0 }]
    h.plans.mockResolvedValue(plans)
    expect(await getPlanOptions.run(ctx(), {})).toEqual({ ok: true, data: { plans } })
  })

  it('no tool result carries the owner phone or a link address', async () => {
    h.status.mockResolvedValue({ store: { name: 'S', status: 'active', plan: null, liveUrl: 'https://s.jeffistores.in' } })
    h.wallet.mockResolvedValue({ balance: 1, minimum: 0, currency: 'INR', unlimited: false, low: true })
    const out = [await getStoreStatus.run(ctx(), {}), await getWalletStatus.run(ctx(), {}), await sendOwnerLink.run(ctx(), { page: 'plans' }), await createOwnerTicket.run(ctx(), { summary: 'x' })]
    const text = JSON.stringify(out)
    expect(text).not.toContain('9876543210')
    expect(text).not.toContain('ecom.jeffistores.in')
  })
})

describe('sendOwnerLink', () => {
  it('accepts only the allow-listed pages', () => {
    for (const page of ['dashboard', 'setup', 'kyb', 'wallet', 'plans', 'whatsapp', 'domains', 'support']) expect(sendOwnerLink.args.safeParse({ page }).success).toBe(true)
    expect(sendOwnerLink.args.safeParse({ page: 'admin' }).success).toBe(false)
    expect(sendOwnerLink.args.safeParse({ page: 'https://evil.example' }).success).toBe(false)
    expect(sendOwnerLink.args.safeParse({}).success).toBe(false)
  })

  it("sends the page link as the owner's own WhatsApp message and tells the model only that it went", async () => {
    const r = await sendOwnerLink.run(ctx(), { page: 'wallet' })
    expect(h.link).toHaveBeenCalledWith('wallet', TENANT)
    expect(h.send).toHaveBeenCalledWith('k1', expect.stringContaining('https://ecom.jeffistores.in/dashboard?tenant=asha-saris'), { actor: 'outreach:agent' }, NOW)
    expect(r).toEqual({ ok: true, data: { sent: true, page: 'wallet', mode: 'sent' }, detail: { messageId: 'm1' } })
  })

  it('stops at the text quota, and reports the send refusal (no consent, opted out) as a code', async () => {
    h.quota.mockResolvedValue('text_limit')
    expect(await sendOwnerLink.run(ctx(), { page: 'wallet' })).toEqual({ ok: false, error: 'text_limit' })
    expect(h.send).not.toHaveBeenCalled()
    h.quota.mockResolvedValue(null)
    h.send.mockResolvedValue({ ok: false, reason: 'opted_out' })
    expect(await sendOwnerLink.run(ctx(), { page: 'wallet' })).toMatchObject({ ok: false, error: 'opted_out' })
  })

  it('refuses when the store no longer exists', async () => {
    h.link.mockResolvedValue(null)
    expect(await sendOwnerLink.run(ctx(), { page: 'kyb' })).toEqual({ ok: false, error: 'no_store' })
    expect(h.send).not.toHaveBeenCalled()
  })
})

describe('createOwnerTicket', () => {
  it("raises the ticket on the owner's conversation and never shows the model the conversation id", async () => {
    const r = await createOwnerTicket.run(ctx(), { summary: 'Cannot link WhatsApp' })
    expect(h.ticket).toHaveBeenCalledWith({ ownerId: OWNER, tenantId: TENANT, phone: PHONE, name: 'Asha', summary: 'Cannot link WhatsApp' })
    expect(r).toEqual({ ok: true, data: { ticket: 'raised', status: 'open' }, detail: { conversationId: 'conv-1' } })
  })

  it('validates the summary: required, trimmed and bounded', () => {
    expect(createOwnerTicket.args.safeParse({ summary: '  ' }).success).toBe(false)
    expect(createOwnerTicket.args.safeParse({ summary: 'x'.repeat(501) }).success).toBe(false)
    expect(createOwnerTicket.args.safeParse({ summary: ' help ' })).toMatchObject({ success: true, data: { summary: 'help' } })
  })
})
