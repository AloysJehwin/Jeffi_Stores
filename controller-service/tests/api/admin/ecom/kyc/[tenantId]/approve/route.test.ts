import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The body's paymentRequired picks the path: Mandatory (the default, so most tests below) runs the
// subscription path; Optional starts the build on approval.

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/tenant-registry', () => ({
  approveKyc: vi.fn(),
  getTenant: vi.fn(),
  listPlans: vi.fn(),
  getKyc: vi.fn(),
  getOwnerById: vi.fn(),
  getTenantWarehouse: vi.fn(),
  saveSubscriptionId: vi.fn(),
  saveLinkedAccountId: vi.fn(),
  getOwnerBankAccount: vi.fn(),
  getOwnerBankWithRoute: vi.fn(),
  persistLinkedAccountToOwnerBank: vi.fn(),
  recordTenantStepEvent: vi.fn(),
  setPaymentRequired: vi.fn(),
  hasService: vi.fn((t: { service_types?: string[] | null }, s: string) => (t?.service_types ?? ['store']).includes(s)),
  reviewServiceApproval: vi.fn(),
  listServiceApprovals: vi.fn().mockResolvedValue([]),
  controlPlanePool: vi.fn(),
  setSubscriptionStatus: vi.fn(),
}))

vi.mock('@controller/lib/kyb/gate', () => ({ kybGate: vi.fn().mockResolvedValue({ ok: true }) }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn() }))
vi.mock('@controller/lib/region/intl-billing', () => ({ intlBillingEnabled: vi.fn() }))

vi.mock('@controller/lib/billing/subscription', () => ({
  startStoreSubscription: vi.fn(),
  currentSubscription: vi.fn(),
}))
vi.mock('@controller/lib/billing/coupon-preview', () => ({ checkoutAddonBacks: vi.fn().mockResolvedValue([]) }))

vi.mock('@/lib/payments/razorpay-route', () => ({
  createLinkedAccount: vi.fn(),
  createRouteStakeholder: vi.fn(),
  configureRouteSettlement: vi.fn(),
  mapBusinessType: vi.fn((t: string) => t),
  inferProfileCategory: vi.fn(() => ({ category: 'ecommerce', subcategory: 'others' })),
  normalizeIndianPhone: vi.fn((p: string | null | undefined) =>
    p && /\d{10}/.test(String(p)) ? String(p).replace(/\D/g, '').slice(-10) : null
  ),
  // Real rule: the PAN's 4th character must match the declared business type. Mirrored here
  // rather than stubbed true so the approval path is exercised with a realistic verdict.
  isValidCompanyPan: vi.fn((pan: string | null | undefined, type: string) => {
    const chars: Record<string, string[]> = {
      partnership: ['F'],
      llp: ['F'],
      private_limited: ['C'],
      public_limited: ['C'],
      ngo: ['T', 'A', 'B'],
      proprietorship: [],
      not_yet_registered: [],
    }
    const p = String(pan ?? '')
      .trim()
      .toUpperCase()
    return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(p) && (chars[type]?.includes(p[3]) ?? false)
  }),
}))

vi.mock('@/lib/shared/ecom-emails', () => ({
  sendKycApprovedEmail: vi.fn().mockResolvedValue(undefined),
  sendServicesReviewedEmail: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@controller/lib/provisioning/start-store', () => ({ startStore: vi.fn() }))
// The linked-account failure path alerts the platform admin; a unit test must not send real mail.
vi.mock('@controller/lib/provisioning/alerts', () => ({ alertProvisioningFailure: vi.fn().mockResolvedValue(undefined) }))

// ---------------------------------------------------------------------------
// Imports after mocks
// ---------------------------------------------------------------------------

import { POST } from '@controller/app/api/(admin)/admin/ecom/kyc/[tenantId]/approve/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import {
  approveKyc,
  getTenant,
  listPlans,
  getKyc,
  getOwnerById,
  getTenantWarehouse,
  saveLinkedAccountId,
  getOwnerBankAccount,
  getOwnerBankWithRoute,
  persistLinkedAccountToOwnerBank,
  setPaymentRequired,
  reviewServiceApproval,
  controlPlanePool,
} from '@/lib/tenant-registry'
import { currentSubscription, startStoreSubscription } from '@controller/lib/billing/subscription'
import {
  createLinkedAccount,
  createRouteStakeholder,
  configureRouteSettlement,
  mapBusinessType,
  inferProfileCategory,
  normalizeIndianPhone,
} from '@/lib/payments/razorpay-route'
import { sendKycApprovedEmail } from '@/lib/shared/ecom-emails'
import { startStore } from '@controller/lib/provisioning/start-store'
import { kybGate } from '@controller/lib/kyb/gate'
import { intlBillingEnabled } from '@controller/lib/region/intl-billing'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// ---------------------------------------------------------------------------
// Helpers / fixtures
// ---------------------------------------------------------------------------

const TENANT_ID = 'tnt-0001'
const ADMIN = { adminId: 'admin-1', email: 'admin@jeffistores.in', role: 'administrator', scopes: [] }

function postReq(body: unknown = {}) {
  return new NextRequest(
    new Request(`http://localhost/api/admin/ecom/kyc/${TENANT_ID}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

const params = { params: Promise.resolve({ tenantId: TENANT_ID }) }

const TENANT = {
  id: TENANT_ID,
  slug: 'acme',
  display_name: 'Acme Store',
  status: 'pending_approval',
  plan: 'basic',
  billing_interval: 'monthly',
  razorpay_linked_account_id: null,
}

const KYC = {
  owner_id: 'own-1',
  business_name: 'Acme Pvt Ltd',
  business_type: 'private_limited',
  product_categories: 'electronics',
  business_address: '42 Main Rd, Chennai, Tamil Nadu, 600001',
  pan: 'AABCU9603R',
  gst_number: '33AABCU9603R1ZM',
}

const OWNER = { email: 'owner@acme.com', name: 'Owner Person' }

const DRAFT = { data: { wh: { sellerPhone: '9123456780', originPincode: '600001' } } }

const BANK = {
  account_number: '000111222333',
  ifsc: 'HDFC0001234',
  verified_name: 'Acme Pvt Ltd',
  holder_name: 'Acme Pvt Ltd',
}

function primeHappyPath() {
  vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
  vi.mocked(getTenant).mockResolvedValue(TENANT as any)
  vi.mocked(getKyc).mockResolvedValue(KYC as any)
  vi.mocked(getOwnerById).mockResolvedValue(OWNER as any)
  vi.mocked(approveKyc).mockResolvedValue(undefined)
  vi.mocked(getTenantWarehouse).mockResolvedValue(DRAFT.data.wh as any)
  vi.mocked(readTenantRegion).mockResolvedValue(INDIA_REGION)
  // Pure helpers: resetAllMocks() wipes the inline vi.mock factory impls, so re-establish them.
  vi.mocked(mapBusinessType).mockImplementation((t: string) => t as any)
  vi.mocked(inferProfileCategory).mockReturnValue({ category: 'ecommerce', subcategory: 'others' })
  vi.mocked(normalizeIndianPhone).mockImplementation((p: string | null | undefined) =>
    p && /\d{10}/.test(String(p)) ? String(p).replace(/\D/g, '').slice(-10) : null
  )
  vi.mocked(createLinkedAccount).mockResolvedValue('acc_link_123')
  vi.mocked(saveLinkedAccountId).mockResolvedValue(undefined)
  vi.mocked(createRouteStakeholder).mockResolvedValue(undefined as any)
  vi.mocked(getOwnerBankAccount).mockResolvedValue(BANK as any)
  vi.mocked(getOwnerBankWithRoute).mockResolvedValue(null as any)
  vi.mocked(persistLinkedAccountToOwnerBank).mockResolvedValue(undefined)
  vi.mocked(configureRouteSettlement).mockResolvedValue({ ok: true } as any)
  vi.mocked(listPlans).mockResolvedValue([{ slug: 'basic', name: 'Basic', tier: 1, monthly_price_inr: '499' }] as any)
  vi.mocked(startStoreSubscription).mockResolvedValue({
    status: 'checkout',
    checkoutUrl: 'https://rzp.io/i/checkout',
    subscriptionId: 'bs-1',
    razorpaySubscriptionId: 'sub_123',
    quote: {},
  } as any)
  vi.mocked(currentSubscription).mockResolvedValue(null)
  vi.mocked(startStore).mockResolvedValue(undefined)
  // controlPlanePool().query() is used for KYC status update and price lookup
  vi.mocked(controlPlanePool).mockReturnValue({
    query: vi.fn().mockResolvedValue({ rows: [{ price: 499 }] }),
  } as any)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/admin/ecom/kyc/[tenantId]/approve', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    primeHappyPath()
  })

  // --- Auth ---

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(401)
  })

  // --- Not found guards ---

  it('returns 404 when tenant not found', async () => {
    vi.mocked(getTenant).mockResolvedValue(null as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatch(/Tenant not found/)
  })

  it('returns 404 when KYC record not found', async () => {
    vi.mocked(getKyc).mockResolvedValue(null as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatch(/KYC record not found/)
  })

  it('returns 404 when owner not found', async () => {
    vi.mocked(getOwnerById).mockResolvedValue(null as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(404)
    expect((await res.json()).error).toMatch(/Owner not found/)
  })

  // --- Happy path ---

  it('approves KYC, creates linked account + subscription, returns checkoutUrl (payment mandatory by default)', async () => {
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.paymentRequired).toBe(true)
    expect(json.checkoutUrl).toBe('https://rzp.io/i/checkout')
    expect(json.linkedAccountId).toBe('acc_link_123')
    expect(approveKyc).toHaveBeenCalledWith(TENANT_ID, ADMIN.email)
    expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, true)
    expect(startStore).not.toHaveBeenCalled()
    expect(createLinkedAccount).toHaveBeenCalled()
    expect(saveLinkedAccountId).toHaveBeenCalledWith(TENANT_ID, 'acc_link_123')
    expect(configureRouteSettlement).toHaveBeenCalled()
    expect(startStoreSubscription).toHaveBeenCalled()
    expect(sendKycApprovedEmail).toHaveBeenCalled()
  })

  // Optional: KYC approval starts provisioning directly, no subscription.
  it('starts provisioning on approval and skips the subscription when payment is optional', async () => {
    const res = await POST(postReq({ paymentRequired: false }), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.paymentRequired).toBe(false)
    expect(json.provisioningStarted).toBe(true)
    expect(json.linkedAccountId).toBe('acc_link_123')
    expect(approveKyc).toHaveBeenCalledWith(TENANT_ID, ADMIN.email)
    expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, false)
    expect(createLinkedAccount).toHaveBeenCalled()
    expect(startStore).toHaveBeenCalledWith({ id: TENANT_ID, store_request: null })
    expect(startStoreSubscription).not.toHaveBeenCalled()
    expect(json.checkoutUrl).toBeUndefined()
    // Approved email without a checkout link ("we're building your store").
    expect(sendKycApprovedEmail).toHaveBeenCalledWith(
      { email: OWNER.email, name: OWNER.name },
      { display_name: TENANT.display_name, slug: TENANT.slug },
      null
    )
  })

  // The old payment-bypass allow-list is gone: Mandatory wins even if its variable is still set.
  it('ignores a leftover ECOM_PAYMENT_BYPASS_EMAILS when payment is mandatory', async () => {
    const prev = process.env.ECOM_PAYMENT_BYPASS_EMAILS
    process.env.ECOM_PAYMENT_BYPASS_EMAILS = OWNER.email
    try {
      const res = await POST(postReq({ paymentRequired: true }), params)
      const json = await res.json()
      expect(res.status).toBe(200)
      expect(json.paymentRequired).toBe(true)
      expect(json.checkoutUrl).toBe('https://rzp.io/i/checkout')
      expect(setPaymentRequired).toHaveBeenCalledTimes(1)
      expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, true)
      expect(startStore).not.toHaveBeenCalled()
    } finally {
      if (prev === undefined) delete process.env.ECOM_PAYMENT_BYPASS_EMAILS
      else process.env.ECOM_PAYMENT_BYPASS_EMAILS = prev
    }
  })

  it('falls back to "admin" reviewer email when admin.email is absent', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...ADMIN, email: undefined } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect(approveKyc).toHaveBeenCalledWith(TENANT_ID, 'admin')
  })

  // --- Idempotent linked account: skip creation when tenant already has one ---

  it('skips linked-account creation when tenant already has razorpay_linked_account_id', async () => {
    vi.mocked(getTenant).mockResolvedValue({ ...TENANT, razorpay_linked_account_id: 'acc_existing' } as any)
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.linkedAccountId).toBe('acc_existing')
    expect(createLinkedAccount).not.toHaveBeenCalled()
  })

  // --- Non-fatal linked account paths ---

  it('continues (non-fatal) when there is no valid owner phone for the linked account', async () => {
    vi.mocked(getTenantWarehouse).mockResolvedValue({ sellerPhone: null } as any)
    const res = await POST(postReq(), params)
    const json = await res.json()
    // linked account creation is skipped/thrown, but subscription still succeeds
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.linkedAccountId).toBeNull()
    expect(createLinkedAccount).not.toHaveBeenCalled()
    expect(startStoreSubscription).toHaveBeenCalled()
  })

  it('continues when the pickup details can not be read', async () => {
    vi.mocked(getTenantWarehouse).mockRejectedValue(new Error('draft db down'))
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    // no phone → linked account skipped, subscription proceeds
    expect(createLinkedAccount).not.toHaveBeenCalled()
  })

  it('continues (non-fatal) when createLinkedAccount throws', async () => {
    vi.mocked(createLinkedAccount).mockRejectedValue({ error: { description: 'KYC pending on Razorpay' } })
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.linkedAccountId).toBeNull()
    expect(startStoreSubscription).toHaveBeenCalled()
  })

  it('logs but continues when createRouteStakeholder throws', async () => {
    vi.mocked(createRouteStakeholder).mockRejectedValue({ message: 'stakeholder failed' })
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    // linked account was still saved despite stakeholder failure
    expect(saveLinkedAccountId).toHaveBeenCalled()
    expect(json.linkedAccountId).toBe('acc_link_123')
  })

  it('logs but continues when settlement config returns ok:false', async () => {
    vi.mocked(configureRouteSettlement).mockResolvedValue({ ok: false, error: 'invalid IFSC' } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect(configureRouteSettlement).toHaveBeenCalled()
    // A store that can sell but not be paid is on its log, not only in the server's output.
    const { recordTenantStepEvent } = await import('@/lib/tenant-registry')
    expect(recordTenantStepEvent).toHaveBeenCalledWith(expect.any(String), 'razorpay_route_bank', 'error', 'invalid IFSC', {})
  })

  it('logs but continues when owner has no bank account on file', async () => {
    vi.mocked(getOwnerBankAccount).mockResolvedValue(null as any)
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.linkedAccountId).toBe('acc_link_123')
    // settlement is never configured without a bank account
    expect(configureRouteSettlement).not.toHaveBeenCalled()
  })

  it('treats a rejected getOwnerBankAccount as no bank on file (caught → null)', async () => {
    vi.mocked(getOwnerBankAccount).mockRejectedValue(new Error('bank lookup down'))
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect(configureRouteSettlement).not.toHaveBeenCalled()
  })

  it('uses holder_name when verified_name is absent on the bank account', async () => {
    vi.mocked(getOwnerBankAccount).mockResolvedValue({ ...BANK, verified_name: null } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    const arg = vi.mocked(configureRouteSettlement).mock.calls[0][1]
    expect(arg.beneficiaryName).toBe(BANK.holder_name)
  })

  // --- Subscription failure ---

  it('returns 500 with kycApproved:true when the subscription creation fails', async () => {
    vi.mocked(startStoreSubscription).mockRejectedValue(new Error('Razorpay 5xx'))
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(500)
    expect(json.ok).toBe(false)
    expect(json.kycApproved).toBe(true)
    expect(json.linkedAccountId).toBe('acc_link_123')
    expect(json.error).toMatch(/Razorpay subscription failed/)
    // approveKyc already ran before the subscription attempt
    expect(approveKyc).toHaveBeenCalled()
  })

  it('surfaces the raw thrown value when the subscription error has no message', async () => {
    // err?.message ?? err → falls back to stringifying the thrown value
    vi.mocked(startStoreSubscription).mockRejectedValue('plain string failure')
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(500)
    expect(json.error).toMatch(/plain string failure/)
  })

  it('refuses to create a linked account without a usable postal code', async () => {
    // Razorpay rejects a non-numeric postal code and aborts the whole linked-account create —
    // taking the stakeholder and settlement bank with it. Stripping digits from an address
    // with none yields '', which `??` does not catch, so "" used to be sent.
    vi.mocked(getTenantWarehouse).mockResolvedValue({ sellerPhone: '9123456780' } as any)
    vi.mocked(getKyc).mockResolvedValue({
      owner_id: 'own-1',
      business_name: 'Acme',
      business_type: 'private_limited',
      product_categories: null,
      business_address: 'fgugcijhvb',
      pan: null,
      gst_number: null,
    } as any)

    const res = await POST(postReq(), params)
    expect(res.status).toBe(200) // non-fatal: go-live still proceeds
    expect(vi.mocked(createLinkedAccount)).not.toHaveBeenCalled()
  })

  it('takes the postal code from the onboarding draft when the address has none', async () => {
    vi.mocked(getKyc).mockResolvedValue({
      owner_id: 'own-1',
      business_name: 'Acme',
      business_type: 'private_limited',
      product_categories: null,
      business_address: 'no digits here',
      pan: null,
      gst_number: null,
    } as any)

    await POST(postReq(), params)
    const arg = vi.mocked(createLinkedAccount).mock.calls[0][0] as any
    expect(arg.postalCode).toBe('600001')
  })

  it('falls back to a 6-digit PIN found in the address', async () => {
    vi.mocked(getTenantWarehouse).mockResolvedValue({ sellerPhone: '9123456780' } as any)
    vi.mocked(getKyc).mockResolvedValue({
      owner_id: 'own-1',
      business_name: 'Acme',
      business_type: 'private_limited',
      product_categories: null,
      business_address: '42 Main Rd, Chennai, TN, 641004',
      pan: null,
      gst_number: null,
    } as any)

    await POST(postReq(), params)
    const arg = vi.mocked(createLinkedAccount).mock.calls[0][0] as any
    expect(arg.postalCode).toBe('641004')
  })

  // --- Null-field fallbacks (exercises the ?? right-hand branches) ---

  it('uses tenant.display_name / owner.email fallbacks when kyc + owner fields are null', async () => {
    vi.mocked(getKyc).mockResolvedValue({
      owner_id: 'own-1',
      business_name: null,
      business_type: null,
      product_categories: null,
      business_address: null,
      pan: null,
      gst_number: null,
    } as any)
    vi.mocked(getOwnerById).mockResolvedValue({ email: 'owner@acme.com', name: null } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    const linkArg = vi.mocked(createLinkedAccount).mock.calls[0][0] as any
    // business_name null → falls back to tenant.display_name
    expect(linkArg.businessName).toBe(TENANT.display_name)
    expect(linkArg.legalBusinessName).toBe(TENANT.display_name)
    // owner.name null → falls back to owner.email
    expect(linkArg.ownerName).toBe('owner@acme.com')
    // pan null → ''; gst_number null → undefined; address null → parsed defaults
    expect(linkArg.pan).toBe('')
    expect(linkArg.gstNumber).toBeUndefined()
    expect(linkArg.city).toBe('India')
    // subscription still created with plan/interval fallbacks
    expect(startStoreSubscription).toHaveBeenCalled()
  })

  it('defaults the billing interval to monthly when the tenant has none', async () => {
    vi.mocked(getTenant).mockResolvedValue({ ...TENANT, billing_interval: null } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    // The engine reads the interval from the tenant row; the route passes the saved price.
    expect(startStoreSubscription).toHaveBeenCalledWith(TENANT_ID, { email: expect.any(String), name: expect.anything() }, 499)
  })

  it('holds a store whose KYB is incomplete, unless the admin approves it anyway', async () => {
    vi.mocked(kybGate).mockResolvedValueOnce({ ok: false, message: 'Verify your business first.', missing: { store: [{ item: 'pan', label: 'PAN' }] } })
    const held = await POST(postReq(), params)
    expect(held.status).toBe(409)
    expect((await held.json()).canForce).toBe(true)
    expect(approveKyc).not.toHaveBeenCalled()

    vi.mocked(kybGate).mockResolvedValueOnce({ ok: false, message: 'Verify your business first.', missing: { store: [{ item: 'pan', label: 'PAN' }] } })
    const forced = await POST(postReq({ force: true }), params)
    expect(forced.status).toBe(200)
    expect(approveKyc).toHaveBeenCalled()
  })

  it('refuses to subscribe a store whose plan is not an active store plan (no fallback to another plan)', async () => {
    vi.mocked(getTenant).mockResolvedValue({ ...TENANT, plan: 'starter' } as any)
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(409)
    expect(json.kycApproved).toBe(true)
    expect(json.error).toContain("'starter'")
    expect(startStoreSubscription).not.toHaveBeenCalled()
  })

  it('answers a repeat approval with the checkout still open', async () => {
    vi.mocked(startStoreSubscription).mockResolvedValue({ status: 'unchanged', quote: {} } as any)
    vi.mocked(currentSubscription).mockResolvedValue({ checkoutUrl: 'https://rzp.io/i/open' } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect((await res.json()).checkoutUrl).toBe('https://rzp.io/i/open')
  })

  it('names a plan coupon’s first payment and what follows it in the approval mail', async () => {
    vi.mocked(currentSubscription).mockResolvedValue({
      checkoutUrl: 'https://rzp.io/i/checkout', amountPaise: 223500, interval: 'monthly', startAt: '2027-04-01T06:00:00.000Z',
      coupon: { codes: ['HALF3'], first: { code: 'HALF3', months: 3, paise: 335300, periodMonths: 3 } },
    } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect(sendKycApprovedEmail).toHaveBeenCalledWith(
      { email: OWNER.email, name: OWNER.name },
      { display_name: TENANT.display_name, slug: TENANT.slug },
      'https://rzp.io/i/checkout',
      { code: 'HALF3', months: 3, firstPaise: 335300, thenPaise: 223500, yearly: false, startsAt: '2027-04-01T06:00:00.000Z' }
    )
  })

  it('names add-ons that come back in the approval mail, with or without a first payment', async () => {
    const { checkoutAddonBacks } = await import('@controller/lib/billing/coupon-preview')
    vi.mocked(currentSubscription).mockResolvedValue({ checkoutUrl: 'https://rzp.io/i/checkout', amountPaise: 273500, interval: 'monthly', startAt: null, coupon: { codes: ['ADS'], first: null } } as any)
    vi.mocked(checkoutAddonBacks).mockResolvedValueOnce([{ id: 'ad_free', code: 'ADS', months: 2, backPaise: 50000, yearly: false }])
    expect((await POST(postReq(), params)).status).toBe(200)
    expect(sendKycApprovedEmail).toHaveBeenLastCalledWith(
      { email: OWNER.email, name: OWNER.name },
      { display_name: TENANT.display_name, slug: TENANT.slug },
      'https://rzp.io/i/checkout',
      null,
      [{ addon: 'Ad-free store', code: 'ADS', months: 2, backPaise: 50000, yearly: false }]
    )
  })

  it('fails when there is nothing to check out', async () => {
    vi.mocked(startStoreSubscription).mockResolvedValue({ status: 'unchanged', quote: {} } as any)
    const res = await POST(postReq(), params)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/nothing to subscribe to/)
  })

  it('still returns 200 when the approval email send rejects (fire-and-forget, caught)', async () => {
    vi.mocked(sendKycApprovedEmail).mockRejectedValue(new Error('SMTP down'))
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(sendKycApprovedEmail).toHaveBeenCalled()
  })

  // --- Store upgrade on a services workspace ---

  it('takes the store path for a services workspace applying for a store', async () => {
    vi.mocked(getTenant).mockResolvedValue({
      ...TENANT,
      status: 'active',
      service_types: ['messaging'],
      store_request: 'pending_approval',
    } as any)
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.checkoutUrl).toBe('https://rzp.io/i/checkout')
    expect(approveKyc).toHaveBeenCalledWith(TENANT_ID, ADMIN.email)
    expect(createLinkedAccount).toHaveBeenCalled()
    expect(reviewServiceApproval).not.toHaveBeenCalled()
  })

  // --- Only a store that is waiting ---

  it.each([
    { status: 'awaiting_payment' },
    { status: 'rejected' },
    { status: 'active', service_types: ['messaging'], store_request: 'awaiting_payment' },
  ])('approves again after a failed payment link or a rejection: %j', async tenant => {
    vi.mocked(getTenant).mockResolvedValue({ ...TENANT, ...tenant } as any)
    expect((await POST(postReq({ paymentRequired: false }), params)).status).toBe(200)
    expect(startStore).toHaveBeenCalledWith({ id: TENANT_ID, store_request: tenant.store_request ? 'awaiting_payment' : null })
  })

  it.each([
    { status: 'active' },
    { status: 'provisioning' },
    { status: 'suspended' },
    { status: 'terminated' },
    { status: 'active', service_types: ['messaging', 'store'], store_request: 'provisioning' },
  ])('leaves a store that moved on alone, even with force: %j', async tenant => {
    vi.mocked(getTenant).mockResolvedValue({ ...TENANT, ...tenant } as any)
    const res = await POST(postReq({ paymentRequired: false, force: true }), params)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: "This store isn't waiting for approval any more. Refresh the page." })
    for (const write of [approveKyc, setPaymentRequired, createLinkedAccount, startStore, startStoreSubscription, sendKycApprovedEmail]) expect(write).not.toHaveBeenCalled()
  })
})

// Outside India: payouts are manual, so no Razorpay Route account, and payment starts Optional.
describe('POST /api/admin/ecom/kyc/[tenantId]/approve — a store outside India', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

  beforeEach(() => {
    vi.clearAllMocks()
    primeHappyPath()
    vi.mocked(readTenantRegion).mockResolvedValue(GERMANY)
  })

  it('opens no Route account and starts the build as Optional by default', async () => {
    const res = await POST(postReq(), params)
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json).toMatchObject({ ok: true, paymentRequired: false, provisioningStarted: true, linkedAccountId: null })
    expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, false)
    expect(startStore).toHaveBeenCalled()
    expect(getOwnerBankWithRoute).not.toHaveBeenCalled()
    expect(createLinkedAccount).not.toHaveBeenCalled()
    expect(configureRouteSettlement).not.toHaveBeenCalled()
    expect(startStoreSubscription).not.toHaveBeenCalled()
  })

  it('refuses Mandatory while cards from abroad are off, before anything is written', async () => {
    vi.mocked(intlBillingEnabled).mockResolvedValue(false)
    const res = await POST(postReq({ paymentRequired: true }), params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('Approve it with payment optional')
    expect(approveKyc).not.toHaveBeenCalled()
    expect(setPaymentRequired).not.toHaveBeenCalled()
    expect(startStoreSubscription).not.toHaveBeenCalled()
  })

  it('bills by card when the administrator chooses Mandatory and cards from abroad are on, without a Route account', async () => {
    vi.mocked(intlBillingEnabled).mockResolvedValue(true)
    const res = await POST(postReq({ paymentRequired: true }), params)
    expect(res.status).toBe(200)
    expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, true)
    expect(startStoreSubscription).toHaveBeenCalled()
    expect(createLinkedAccount).not.toHaveBeenCalled()
  })

  it('falls back to the Indian default when the region cannot be read', async () => {
    vi.mocked(readTenantRegion).mockRejectedValue(new Error('db down'))
    const res = await POST(postReq(), params)
    expect(res.status).toBe(200)
    expect(setPaymentRequired).toHaveBeenCalledWith(TENANT_ID, true)
    expect(createLinkedAccount).toHaveBeenCalled()
  })
})
