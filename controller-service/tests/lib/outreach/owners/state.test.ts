// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  cp: vi.fn(), getKyc: vi.fn(), getTenant: vi.fn(), domains: vi.fn(), listPlans: vi.fn(), ctx: vi.fn(), runWith: vi.fn(), wallet: vi.fn(), senders: vi.fn(), billing: vi.fn(),
  guide: vi.fn(), kybView: vi.fn(), openConv: vi.fn(), note: vi.fn(),
}))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: h.cp }), getKyc: h.getKyc, getTenant: h.getTenant, listCustomDomains: h.domains, listPlans: h.listPlans }))
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'jeffistores.in' }))
vi.mock('@/lib/tenant-registry/host-resolution', () => ({ lookupTenantContextById: h.ctx }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: h.runWith }))
vi.mock('@/lib/payments/wallet', () => ({ getTenantWallet: h.wallet, WALLET_PICKUP_MIN_FLOOR_INR: 500 }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ listTenantSenders: h.senders }))
vi.mock('@controller/lib/billing/overview', () => ({ billingOverview: h.billing }))
vi.mock('@/lib/setup-guide/status', () => ({ getSetupGuide: h.guide }))
vi.mock('@controller/lib/kyb/view', () => ({ loadKybView: h.kybView }))
vi.mock('@controller/lib/kyb/requirements', () => ({ ITEM_LABEL: { pan: 'PAN', gst: 'GST registration', bank: 'Payout bank account' } }))
vi.mock('@controller/lib/owner-support/store', () => ({ openConversation: h.openConv, addSystemNote: h.note }))

import { loadKybStatus, loadPlanOptions, loadSetupChecklist, loadStoreStatus, loadWalletStatus, OWNER_LINK_PAGES, ownerLinkFor, raiseOwnerTicket } from '@controller/lib/outreach/owners/state'

const TENANT = '11111111-1111-4111-8111-111111111111'
const OWNER = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-12-02T06:00:00Z')

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  h.getTenant.mockResolvedValue({ id: TENANT, slug: 'asha-saris', display_name: 'Asha Saris', status: 'active', plan: 'growth', service_types: ['store'] })
  h.domains.mockResolvedValue([])
  h.billing.mockResolvedValue({ lines: [] })
  h.ctx.mockResolvedValue({ tenantId: TENANT })
  h.runWith.mockImplementation(async (_c: unknown, fn: () => unknown) => fn())
  h.guide.mockResolvedValue({ counts: { done: 2, total: 5 }, steps: [] })
  h.senders.mockResolvedValue([])
  h.getKyc.mockResolvedValue(null)
  h.cp.mockResolvedValue({ rows: [{ slug: 'asha-saris' }] })
})

describe('loadStoreStatus', () => {
  it('assembles plan, status, live address, setup progress, WhatsApp and domain', async () => {
    h.billing.mockResolvedValue({ lines: [{ status: 'trial', trialEndsAt: '2026-12-05T06:00:00.000Z' }, { status: 'active', trialEndsAt: null }] })
    h.guide.mockResolvedValue({ counts: { done: 2, total: 5 }, steps: [{ id: 'a', title: 'Optional thing', status: 'todo', optional: true }, { id: 'b', title: 'Add products', status: 'todo', optional: false }, { id: 'c', title: 'Done', status: 'done', optional: false }] })
    h.senders.mockResolvedValue([{ channel: 'whatsapp', audience: 'customer', status: 'active' }])
    const s = await loadStoreStatus(TENANT, NOW)
    expect(s).toEqual({
      store: { name: 'Asha Saris', status: 'active', plan: 'growth', liveUrl: 'https://asha-saris.jeffistores.in' },
      trial: { endsAt: '2026-12-05T06:00:00.000Z', daysLeft: 3 },
      setup: { done: 2, total: 5, next: 'Add products' },
      whatsappLinked: true,
      customDomain: { state: 'none', domain: null },
    })
  })

  it('reads the setup progress inside the store context and uses a verified custom domain as the live address', async () => {
    h.domains.mockResolvedValue([{ domain: 'ashasaris.in', status: 'verified' }])
    const s = await loadStoreStatus(TENANT, NOW)
    expect(h.ctx).toHaveBeenCalledWith(TENANT)
    expect(h.runWith).toHaveBeenCalledWith({ tenantId: TENANT }, expect.any(Function))
    expect(s?.store.liveUrl).toBe('https://ashasaris.in')
    expect(s?.customDomain).toEqual({ state: 'verified', domain: 'ashasaris.in' })
  })

  it('names a domain waiting on its certificate pending and a lapsed one failed', async () => {
    h.domains.mockResolvedValue([{ domain: 'a.in', status: 'cert-pending' }])
    expect((await loadStoreStatus(TENANT, NOW))?.customDomain.state).toBe('pending')
    h.domains.mockResolvedValue([{ domain: 'a.in', status: 'expired' }])
    expect((await loadStoreStatus(TENANT, NOW))?.customDomain.state).toBe('failed')
  })

  it('leaves out a part that could not be read, and is null for an unknown store', async () => {
    h.ctx.mockResolvedValue(null)
    h.senders.mockRejectedValue(new Error('down'))
    const s = await loadStoreStatus(TENANT, NOW)
    expect(s?.setup).toBeNull()
    expect(s?.whatsappLinked).toBeNull()
    h.getTenant.mockResolvedValue(null)
    expect(await loadStoreStatus(TENANT, NOW)).toBeNull()
  })
})

describe('loadSetupChecklist', () => {
  it('lists open steps required first, capped at ten, as small lines', async () => {
    const steps = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, title: `Step ${i}`, status: 'todo', optional: i % 2 === 0, secretField: 'x' }))
    h.guide.mockResolvedValue({ counts: { done: 1, total: 15 }, steps })
    const c = await loadSetupChecklist(TENANT)
    expect(c?.left).toHaveLength(10)
    expect(c?.left[0].optional).toBe(false)
    expect(Object.keys(c!.left[0]).sort()).toEqual(['id', 'optional', 'status', 'title'])
  })
})

describe('loadKybStatus', () => {
  it('shows the status, why it was rejected and what is missing, never a document number', async () => {
    h.kybView.mockResolvedValue({
      status: 'rejected',
      reviewerNote: 'The PAN name does not match the business name',
      profile: { pan: 'ABCDE1234F', gstin: '27ABCDE1234F1Z5' },
      services: { store: { todo: ['pan', 'bank'] } },
      items: { pan: { state: 'rejected', problem: 'Name mismatch', docType: 'pan' }, bank: { state: 'missing' } },
    })
    const k = await loadKybStatus(TENANT, OWNER)
    expect(h.kybView).toHaveBeenCalledWith({ id: TENANT, service_types: ['store'] }, OWNER)
    expect(k).toEqual({
      status: 'rejected',
      rejectedBecause: 'The PAN name does not match the business name',
      missing: [
        { item: 'pan', label: 'PAN', state: 'rejected', problem: 'Name mismatch' },
        { item: 'bank', label: 'Payout bank account', state: 'missing', problem: null },
      ],
    })
    const text = JSON.stringify(k)
    expect(text).not.toContain('ABCDE1234F')
    expect(text).not.toContain('27ABCDE')
  })

  it('gives a reason only for a rejection', async () => {
    h.kybView.mockResolvedValue({ status: 'pending', reviewerNote: 'internal remark', services: { store: { todo: [] } }, items: {} })
    expect((await loadKybStatus(TENANT, OWNER))?.rejectedBecause).toBeNull()
  })
})

describe('loadWalletStatus', () => {
  it.each([
    [{ balance: 100, minBalance: 0, unlimited: false }, true],
    [{ balance: 450, minBalance: 0, unlimited: false }, true],
    [{ balance: 900, minBalance: 0, unlimited: false }, false],
    [{ balance: 900, minBalance: 1000, unlimited: false }, true],
    [{ balance: 0, minBalance: 0, unlimited: true }, false],
  ])('%j is low: %s', async (w, low) => {
    h.wallet.mockResolvedValue({ ...w, currency: 'INR', ledger: [{ note: 'Razorpay pay_123' }] })
    const r = await loadWalletStatus(TENANT)
    expect(r?.low).toBe(low)
    expect(r).not.toHaveProperty('ledger')
    expect(h.wallet).toHaveBeenCalledWith(TENANT, 0)
  })
})

describe('loadPlanOptions', () => {
  it('maps the plans table rows to numbers and nothing else', async () => {
    h.listPlans.mockResolvedValue([{ slug: 'starter', name: 'Starter', tier: 1, monthly_price_inr: '499.00', max_custom_domains: 0 }, { slug: 'growth', name: 'Growth', tier: 2, monthly_price_inr: '1499.00', max_custom_domains: 2 }])
    expect(await loadPlanOptions()).toEqual([
      { slug: 'starter', name: 'Starter', monthlyPriceInr: 499, customDomains: 0 },
      { slug: 'growth', name: 'Growth', monthlyPriceInr: 1499, customDomains: 2 },
    ])
    expect(h.listPlans).toHaveBeenCalledWith('store')
  })
})

describe('ownerLinkFor', () => {
  it('has an address for each allow-listed page and none outside it', async () => {
    for (const page of OWNER_LINK_PAGES) expect(await ownerLinkFor(page, TENANT)).toMatch(/^https:\/\//)
    expect(OWNER_LINK_PAGES).toEqual(['dashboard', 'setup', 'kyb', 'wallet', 'plans', 'whatsapp', 'domains', 'support'])
  })

  it('opens the owner portal with the store picked, and the store admin for setup and WhatsApp', async () => {
    expect(await ownerLinkFor('wallet', TENANT)).toBe('https://ecom.jeffistores.in/dashboard/wallet?tenant=asha-saris')
    expect(await ownerLinkFor('kyb', TENANT)).toBe('https://ecom.jeffistores.in/dashboard/business?tenant=asha-saris')
    expect(await ownerLinkFor('plans', TENANT)).toBe('https://ecom.jeffistores.in/dashboard/billing?tenant=asha-saris')
    expect(await ownerLinkFor('setup', TENANT)).toBe('https://admin-asha-saris.jeffistores.in/admin/setup')
    expect(await ownerLinkFor('whatsapp', TENANT)).toBe('https://admin-asha-saris.jeffistores.in/admin/settings/site-controls?tab=notifications')
  })

  it('honours the configured owner portal address and is null for an unknown store', async () => {
    vi.stubEnv('NEXT_PUBLIC_ECOM_URL', 'https://ecom.example.test/')
    expect(await ownerLinkFor('dashboard', TENANT)).toBe('https://ecom.example.test/dashboard?tenant=asha-saris')
    h.cp.mockResolvedValue({ rows: [] })
    expect(await ownerLinkFor('dashboard', TENANT)).toBeNull()
  })
})

describe('raiseOwnerTicket', () => {
  it("opens the owner's conversation, adds the agent's line as a system note and reopens it for the team", async () => {
    h.openConv.mockResolvedValue({ id: 'conv-1' })
    const r = await raiseOwnerTicket({ ownerId: OWNER, tenantId: TENANT, phone: '+919876543210', name: 'Asha', summary: 'WhatsApp will not link' })
    expect(h.openConv).toHaveBeenCalledWith(expect.objectContaining({ ownerId: OWNER, tenantId: TENANT, channel: 'whatsapp', contactPhone: '+919876543210' }))
    expect(h.note).toHaveBeenCalledWith('conv-1', 'whatsapp', 'Raised by the outreach agent: WhatsApp will not link')
    const [sql, p] = h.cp.mock.calls[0]
    expect(sql).toContain("status = 'open'")
    expect(sql).toContain('unread_count = unread_count + 1')
    expect(p).toEqual(['conv-1'])
    expect(r).toEqual({ conversationId: 'conv-1', status: 'open' })
  })
})
