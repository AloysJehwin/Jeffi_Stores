import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({
  owner: vi.fn(),
  tenants: vi.fn(),
  bank: vi.fn(),
  apply: vi.fn(),
  create: vi.fn(),
  link: vi.fn(),
  kyc: vi.fn(),
  addServices: vi.fn(),
  saveCompute: vi.fn(),
  planCompute: vi.fn(),
  flag: vi.fn(() => false),
  quote: vi.fn(),
  docs: vi.fn(),
  kybProfile: vi.fn(),
  kybDoc: vi.fn(),
}))

// The owner's session, and the workspace picked in the portal (ecom_tenant) when a test sets one.
const jar = vi.hoisted(() => ({ tenant: null as string | null }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (name === 'ecom_tenant' ? (jar.tenant ? { value: jar.tenant } : undefined) : { value: 'sid' }) }),
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: m.owner }))
vi.mock('@/lib/auth/session-signals-request', () => ({ extractSessionSignals: () => ({}) }))
vi.mock('@/lib/tenant-registry', () => ({
  createTenant: m.create,
  linkOwnerTenant: m.link,
  hasVerifiedBank: m.bank,
  saveSubscriptionId: vi.fn(),
  listPlans: vi.fn(),
  getOwnerTenants: m.tenants,
  saveKyc: m.kyc,
  markDraftSubmitted: vi.fn(),
  getDraft: vi.fn().mockResolvedValue({ data: {} }),
  saveDraft: vi.fn(),
  saveIntegrationCredential: vi.fn(),
  updateOwnerName: vi.fn(),
  hasService: (t: { service_types?: string[] | null }, s: string) => (t.service_types ?? ['store']).includes(s),
  applyStoreUpgrade: m.apply,
  addTenantServices: m.addServices,
  requestServiceApproval: vi.fn(),
  ownerPhoneE164: (v: string | null | undefined) => v ?? null,
}))
vi.mock('@/lib/shared/ecom-emails', () => ({ sendKycSubmittedEmail: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@controller/lib/k8s/capacity', () => ({ dedicatedCapacityError: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/shipping/delhivery', () => ({ verifyDelhiveryToken: vi.fn() }))
vi.mock('@controller/lib/compute/catalog', () => ({ computeSpecEnabled: m.flag, getCatalog: vi.fn(), planCompute: m.planCompute }))
vi.mock('@controller/lib/compute/quote', () => ({ quoteForPlan: m.quote }))
vi.mock('@controller/lib/compute/store', () => ({ saveDesiredCompute: m.saveCompute }))
vi.mock('@controller/lib/catalog/compliance-docs', () => ({ saveComplianceDocuments: m.docs }))
vi.mock('@controller/lib/kyb/store', () => ({
  saveKybProfile: m.kybProfile,
  upsertKybDocument: m.kybDoc,
  listKybDocuments: vi.fn().mockResolvedValue([]),
  setOwnerNote: vi.fn(),
  setGstCertKey: vi.fn(),
}))
vi.mock('@controller/lib/kyb/analyze', () => ({ queueRecheck: vi.fn().mockResolvedValue({ count: 0, run: vi.fn() }) }))
const r = vi.hoisted(() => ({ intl: vi.fn(), save: vi.fn(), addons: vi.fn(async () => {}), design: vi.fn(async () => {}), unpaid: vi.fn(async () => false), unused: vi.fn(async () => false) }))
vi.mock('@controller/lib/site-studio/design-payment', () => ({ designSubmitted: r.design, designUnpaid: r.unpaid, designUnused: r.unused }))
vi.mock('@/lib/billing/requested-addons', () => ({ setRequestedAddons: r.addons }))
vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: r.intl }))
vi.mock('@controller/lib/region/tenant-region', () => ({ saveSignupRegion: r.save }))

import { POST } from '@controller/app/api/(ecom)/ecom/onboard/submit/route'
import { presetSpec, withDedicatedDb } from '@/lib/compute/presets'
import { verifyDelhiveryToken } from '@/lib/shipping/delhivery'

const SERVICES = { id: 't-1', slug: 'acme', service_types: ['messaging'], store_request: null, status: 'active' }
const BODY = {
  planSlug: 'basic',
  displayName: 'Acme',
  slug: 'acme',
  ownerName: 'Aloys',
  businessName: 'Acme Traders',
  businessType: 'partnership',
  entityType: 'partnership',
  pan: 'AAPFU0939F',
  businessAddress: '1 MG Road, Mumbai, Maharashtra 400001',
  addressLine: '1 MG Road',
  city: 'Mumbai',
  state: 'Maharashtra',
  pincode: '400001',
  authorizedName: 'Aloys',
  authorizedDesignation: 'Partner',
  gstRegistered: true,
  gstNumber: '27AAPFU0939F1ZV',
  kybDocs: { pan_card: { s3Key: 'kyc/o-1/pan_card/p.pdf', fileName: 'pan.pdf' }, gst_cert: { s3Key: 'kyc/o-1/gst_cert/g.pdf', fileName: 'gst.pdf' } },
  warehouse: { originPincode: '560001', sellerPhone: '9876543210', sellerAddress: '1 MG Road' },
  legalsAccepted: true,
  compliance: { answers: { restricted: false, import: false } },
}
// Outside India (lib/kyb/intl.ts): an ID, a proof of address and a VAT number; no PAN, GST or payout account.
const GERMANY = {
  planSlug: 'basic',
  displayName: 'Fischer',
  slug: 'fischer',
  ownerName: 'Lena Fischer',
  region: { country: 'DE', currency: 'EUR' },
  businessName: 'Fischer Handel GmbH',
  businessAddress: 'Invalidenstraße 1, Berlin, 10115, Germany',
  addressLine: 'Invalidenstraße 1',
  city: 'Berlin',
  pincode: '10115',
  taxId: '123456789',
  authorizedName: 'Lena Fischer',
  kybDocs: {
    photo_id: { s3Key: 'kyc/o-1/photo_id/id.pdf', fileName: 'id.pdf' },
    address_proof: { s3Key: 'kyc/o-1/address_proof/bill.pdf', fileName: 'bill.pdf' },
  },
  warehouse: { originPincode: '10115', sellerPhone: '+49301234567', sellerAddress: 'Invalidenstraße 1, Berlin, 10115, Germany' },
  mobile: '+4915112345678',
  legalsAccepted: true,
  compliance: { answers: { restricted: false } },
}
const req = (body: unknown, query = '') =>
  new NextRequest(`https://ecom.jeffistores.in/api/ecom/onboard/submit${query}`, { method: 'POST', body: JSON.stringify(body) })

beforeEach(() => {
  jar.tenant = null
})

describe('onboard submit — store upgrade on a services workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.flag.mockReturnValue(false)
    m.quote.mockResolvedValue({ validation: { ok: true, errors: [] }, capacityError: null })
    m.owner.mockResolvedValue({ id: 'o-1', email: 'o@acme.test' })
    m.tenants.mockResolvedValue([SERVICES])
    m.bank.mockResolvedValue(true)
    m.apply.mockResolvedValue({ ok: true })
    m.docs.mockResolvedValue(undefined)
    m.planCompute.mockImplementation(async (slug: string) =>
      ({ basic: { slug, minPreset: 'basic', defaultPreset: 'basic' }, growth: { slug, minPreset: 'small', defaultPreset: 'small' } } as any)[slug] ?? null
    )
  })

  it('updates the existing tenant and queues the store for review without adding store', async () => {
    const res = await POST(req(BODY))
    expect(res.status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith('t-1', expect.objectContaining({ planSlug: 'basic' }))
    expect(m.create).not.toHaveBeenCalled()
    expect(m.link).not.toHaveBeenCalled()
    expect(m.addServices).not.toHaveBeenCalled()
    expect(m.kyc).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ review_again: true, pan: 'AAPFU0939F', gst_cert_s3_key: 'kyc/o-1/gst_cert/g.pdf' }))
    expect(m.kybProfile).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ entityType: 'partnership', gstRegistered: true, gstin: '27AAPFU0939F1ZV', state: 'Maharashtra' }))
    expect(m.kybDoc).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ docType: 'pan_card', number: 'AAPFU0939F', s3Key: 'kyc/o-1/pan_card/p.pdf' }))
  })

  it('always saves a priced compute row: Basic is the basic preset, even when a size was sent', async () => {
    const res = await POST(req({ ...BODY, compute: presetSpec('large') }))
    expect(res.status).toBe(200)
    expect(m.saveCompute).toHaveBeenCalledWith('t-1', presetSpec('basic'))
  })

  it("keeps Basic's server but takes its database choice when owners may choose", async () => {
    m.flag.mockReturnValue(true)
    const db = withDedicatedDb(presetSpec('basic'), 'basic').db
    const res = await POST(req({ ...BODY, compute: { ...presetSpec('large'), db } }))
    expect(res.status).toBe(200)
    expect(m.saveCompute).toHaveBeenCalledWith('t-1', { ...presetSpec('basic'), db })
    m.saveCompute.mockClear()
    await POST(req({ ...BODY, compute: presetSpec('large') }))
    expect(m.saveCompute).toHaveBeenCalledWith('t-1', presetSpec('basic'))
  })

  it("prices a paid plan at its floor size while owners can't choose one", async () => {
    const res = await POST(req({ ...BODY, planSlug: 'growth' }))
    expect(res.status).toBe(200)
    expect(m.saveCompute).toHaveBeenCalledWith('t-1', presetSpec('small'))
  })

  it('rejects without a verified bank account', async () => {
    m.bank.mockResolvedValue(false)
    const res = await POST(req(BODY))
    expect(res.status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('rejects without the legal terms', async () => {
    const res = await POST(req({ ...BODY, legalsAccepted: false }))
    expect(res.status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it("files the licences under their category, and refuses another owner's upload", async () => {
    const iec = { s3Key: 'kyc/o-1/iec/a.pdf', fileName: 'iec.pdf', number: 'abcde12345' }
    const body = { ...BODY, compliance: { answers: { restricted: false, import: true }, docs: { iec } } }
    expect((await POST(req(body))).status).toBe(200)
    expect(m.docs).toHaveBeenCalledWith('t-1', 'o-1', [
      { docType: 'iec', category: 'General', number: 'ABCDE12345', expiresOn: null, s3Key: 'kyc/o-1/iec/a.pdf', fileName: 'iec.pdf' },
    ])
    m.apply.mockClear()
    const theirs = { ...body, compliance: { ...body.compliance, docs: { iec: { ...iec, s3Key: 'kyc/o-2/iec/a.pdf' } } } }
    expect((await POST(req(theirs))).status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('refuses an application whose design chosen in Your site is not paid for, with the code the wizard knows', async () => {
    r.unpaid.mockResolvedValueOnce(true)
    const res = await POST(req(BODY))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'design_unpaid', error: expect.stringMatching(/standard design/) })
    expect(r.unpaid).toHaveBeenCalledWith('o-1', false)
    expect(m.apply).not.toHaveBeenCalled()
    expect((await POST(req(BODY))).status).toBe(200)
  })

  it('asks before an application leaves out a design that is paid for, and takes it once the owner says so', async () => {
    r.unused.mockResolvedValue(true)
    const res = await POST(req(BODY))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'design_unused', error: expect.stringMatching(/already paid for a site design/) })
    expect(m.apply).not.toHaveBeenCalled()
    expect((await POST(req({ ...BODY, withoutDesign: true }))).status).toBe(200)
    expect(m.apply).toHaveBeenCalledTimes(1)
    r.unused.mockResolvedValue(false)
  })

  it('still refuses a second application while one is open', async () => {
    m.tenants.mockResolvedValue([{ ...SERVICES, store_request: 'pending_approval' }])
    const res = await POST(req(BODY))
    expect(res.status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })

  // Two workspaces without a store, as after merging one person's two customers (newest first, as listed).
  const OLDER = { ...SERVICES, id: 't-0', slug: 'acme-old', service_types: ['showcase'], created_at: '2026-10-01T09:00:00.000Z' }
  const NEWER = { ...SERVICES, created_at: '2026-12-01T09:00:00.000Z' }

  it('with several workspaces without a store, upgrades the one picked in the portal', async () => {
    m.tenants.mockResolvedValue([NEWER, OLDER])
    jar.tenant = 'acme'
    expect((await POST(req(BODY))).status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith('t-1', expect.objectContaining({ planSlug: 'basic' }))
    expect(m.create).not.toHaveBeenCalled()
    m.apply.mockClear()
    expect((await POST(req(BODY, '?tenant=acme-old'))).status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith('t-0', expect.anything())
  })

  it('takes the oldest when none of them is picked', async () => {
    m.tenants.mockResolvedValue([NEWER, OLDER])
    expect((await POST(req(BODY))).status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith('t-0', expect.anything())
    m.apply.mockClear()
    jar.tenant = 'not-theirs'
    expect((await POST(req(BODY))).status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith('t-0', expect.anything())
    expect(m.create).not.toHaveBeenCalled()
  })

  it('refuses while any of them has a store or a store application', async () => {
    m.tenants.mockResolvedValue([NEWER, { ...OLDER, service_types: ['showcase', 'store'] }])
    expect((await POST(req(BODY))).status).toBe(400)
    m.tenants.mockResolvedValue([NEWER, { ...OLDER, store_request: 'awaiting_payment' }])
    jar.tenant = 'acme'
    expect((await POST(req(BODY))).status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
    expect(m.create).not.toHaveBeenCalled()
  })
})

describe('onboard submit — where the business is based', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.flag.mockReturnValue(false)
    m.quote.mockResolvedValue({ validation: { ok: true, errors: [] }, capacityError: null })
    m.owner.mockResolvedValue({ id: 'o-1', email: 'o@acme.test' })
    m.tenants.mockResolvedValue([SERVICES])
    m.bank.mockResolvedValue(true)
    m.apply.mockResolvedValue({ ok: true })
    m.docs.mockResolvedValue(undefined)
    m.planCompute.mockResolvedValue({ slug: 'basic', minPreset: 'basic', defaultPreset: 'basic' })
    r.intl.mockResolvedValue(false)
    r.save.mockResolvedValue(undefined)
  })

  it('sends no region for India and writes the India defaults without asking the switch', async () => {
    expect((await POST(req(BODY))).status).toBe(200)
    expect(r.save).toHaveBeenCalledWith('t-1', undefined)
    expect(r.intl).not.toHaveBeenCalled()
  })

  it('refuses a country outside India while international sign-ups are off', async () => {
    const res = await POST(req({ ...BODY, region: { country: 'DE', currency: 'EUR' } }))
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('signup_country_closed')
    expect(m.apply).not.toHaveBeenCalled()
    expect(r.save).not.toHaveBeenCalled()
  })

  it('writes the chosen region once they are on', async () => {
    r.intl.mockResolvedValue(true)
    expect((await POST(req({ ...GERMANY, region: { country: 'de', currency: 'eur' } }))).status).toBe(200)
    expect(r.save).toHaveBeenCalledWith('t-1', { country: 'DE', currency: 'EUR' })
    // The design's payment goes by the country of the application too.
    expect(r.unpaid).toHaveBeenLastCalledWith('o-1', true)
  })

  it('never takes a sanctioned country, and refuses a zone from another country', async () => {
    r.intl.mockResolvedValue(true)
    expect([400, 403]).toContain((await POST(req({ ...BODY, region: { country: 'IR' } }))).status)
    expect((await POST(req({ ...BODY, region: { country: 'DE', timeZone: 'Asia/Tokyo' } }))).status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })
})

describe('onboard submit — a store outside India', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    m.flag.mockReturnValue(false)
    m.quote.mockResolvedValue({ validation: { ok: true, errors: [] }, capacityError: null })
    m.owner.mockResolvedValue({ id: 'o-1', email: 'o@fischer.test' })
    m.tenants.mockResolvedValue([SERVICES])
    m.bank.mockResolvedValue(false)
    m.apply.mockResolvedValue({ ok: true })
    m.planCompute.mockResolvedValue({ slug: 'basic', minPreset: 'basic', defaultPreset: 'basic' })
    r.intl.mockResolvedValue(true)
    r.save.mockResolvedValue(undefined)
  })

  it('takes a German application with no payout account, courier check or Indian licences', async () => {
    expect((await POST(req(GERMANY))).status).toBe(200)
    expect(m.bank).not.toHaveBeenCalled()
    expect(verifyDelhiveryToken).not.toHaveBeenCalled()
    expect(m.docs).not.toHaveBeenCalled()
    expect(m.apply).toHaveBeenCalledWith('t-1', expect.objectContaining({ ownDelhivery: false, ownShiprocket: false, ownRazorpay: false }))
    expect(r.save).toHaveBeenCalledWith('t-1', { country: 'DE', currency: 'EUR' })
    expect(m.kyc).toHaveBeenCalledWith(
      't-1',
      'o-1',
      expect.objectContaining({ pan: 'DE123456789', gst_number: null, gst_cert_s3_key: null, business_type: null, mobile: '+4915112345678', review_again: true })
    )
    expect(m.kybProfile).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ legalName: 'Fischer Handel GmbH', city: 'Berlin', state: '', pincode: '10115', pan: 'DE123456789' }))
    expect(m.kybDoc).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ docType: 'photo_id', s3Key: 'kyc/o-1/photo_id/id.pdf' }))
    expect(m.kybDoc).toHaveBeenCalledWith('t-1', 'o-1', expect.objectContaining({ docType: 'address_proof', s3Key: 'kyc/o-1/address_proof/bill.pdf' }))
  })

  it('leaves SMS & WhatsApp for later: a store abroad needs a number of its own first', async () => {
    expect((await POST(req({ ...GERMANY, addons: ['messaging', 'ad_free'] }))).status).toBe(200)
    expect(r.addons).toHaveBeenCalledWith('t-1', ['ad_free'])
  })

  it('opens a new store with its pickup address and no Indian accounts', async () => {
    m.tenants.mockResolvedValue([])
    m.create.mockResolvedValue({ ok: true, tenantId: 't-2', slug: 'fischer' })
    expect((await POST(req(GERMANY))).status).toBe(200)
    expect(m.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'pending_approval', ownDelhivery: false, ownShiprocket: false, ownRazorpay: false, warehouse: GERMANY.warehouse })
    )
    expect(m.link).toHaveBeenCalledWith('o-1', 't-2')
    expect(r.design).toHaveBeenCalledWith('o-1', 't-2')
    // The design's tax invoice names the buyer: only once their details are saved.
    expect(r.design.mock.invocationCallOrder[0]).toBeGreaterThan(m.kybProfile.mock.invocationCallOrder[0])
    expect(r.save).toHaveBeenCalledWith('t-2', { country: 'DE', currency: 'EUR' })
  })

  it('needs the VAT number of a business in the EU', async () => {
    const res = await POST(req({ ...GERMANY, taxId: '' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Enter the business’s VAT number.')
    expect(m.apply).not.toHaveBeenCalled()
  })

  it("needs the ID and the proof of address, each this owner's upload", async () => {
    expect((await POST(req({ ...GERMANY, kybDocs: { photo_id: GERMANY.kybDocs.photo_id } }))).status).toBe(400)
    const theirs = { ...GERMANY, kybDocs: { ...GERMANY.kybDocs, address_proof: { s3Key: 'kyc/o-2/address_proof/bill.pdf' } } }
    expect((await POST(req(theirs))).status).toBe(400)
    expect(m.apply).not.toHaveBeenCalled()
  })

  it('offers no Indian payouts or couriers, and still waits for the country to open', async () => {
    expect((await POST(req({ ...GERMANY, ownRazorpay: true }))).status).toBe(400)
    r.intl.mockResolvedValue(false)
    const closed = await POST(req(GERMANY))
    expect(closed.status).toBe(403)
    expect((await closed.json()).code).toBe('signup_country_closed')
    expect(m.apply).not.toHaveBeenCalled()
  })
})
