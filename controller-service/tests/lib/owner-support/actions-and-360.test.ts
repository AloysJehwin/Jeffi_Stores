import { describe, it, expect, vi, beforeEach } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
const reg = vi.hoisted(() => ({
  controlPlanePool: () => pool,
  getProvisioningJob: vi.fn<(...a: any[]) => any>(),
  resumeProvisioningJob: vi.fn<(...a: any[]) => any>(),
  getTenant: vi.fn<(...a: any[]) => any>(),
  getTenantOwners: vi.fn<(...a: any[]) => any>(),
  getKyc: vi.fn<(...a: any[]) => any>(),
  listServiceApprovals: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@/lib/tenant-registry', () => reg)
vi.mock('@/lib/tenant-registry/shared', () => ({ ROOT_DOMAIN: 'jeffistores.in' }))
const emails = vi.hoisted(() => ({ sendKycApprovedEmail: vi.fn<(...a: any[]) => any>(), sendStoreLiveEmail: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/ecom-emails', () => emails)
const steps = vi.hoisted(() => ({ advanceProvisioningJob: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/provisioning/steps', () => steps)
vi.mock('@controller/lib/provisioning/pipeline', () => ({ LEGACY_STEP_IDS: ['legacy'] }))
vi.mock('@controller/lib/provisioning', () => ({ getProvisioningProvider: () => 'provider' }))
const sub = vi.hoisted(() => ({ currentSubscription: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/billing/subscription', () => sub)
const host = vi.hoisted(() => ({ lookupTenantContextById: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry/host-resolution', () => host)
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_c: unknown, fn: () => unknown) => fn() }))
const db = vi.hoisted(() => ({ queryMany: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/db', () => db)
const wallet = vi.hoisted(() => ({ getTenantWallet: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/payments/wallet', () => wallet)
const senders = vi.hoisted(() => ({ listTenantSenders: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/messaging/tenant-senders', () => senders)
const billing = vi.hoisted(() => ({ billingOverview: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/billing/overview', () => billing)
const fleet = vi.hoisted(() => ({ getFleet: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/ecom/fleet', () => fleet)
const store = vi.hoisted(() => ({ tenantConversations: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)

import { emailAvailability, extendTrial, resendOwnerEmail, retryProvisioning } from '@controller/lib/owner-support/actions'
import { loadTenant360 } from '@controller/lib/owner-support/tenant360'

const TID = '11111111-1111-4111-8111-111111111111'
const owner = { email: 'o@x.in', name: 'O', display_name: 'Acme', slug: 'acme', plan: 'pro', status: 'active', service_types: ['store'], kyc_status: 'approved' }

beforeEach(() => {
  vi.clearAllMocks()
  pool.query.mockResolvedValue({ rows: [] })
})

describe('emailAvailability', () => {
  it('welcome needs a live store; verification an approved application', () => {
    expect(emailAvailability(null).every(e => !e.available && e.reason === 'No owner on this store')).toBe(true)
    expect(emailAvailability({ status: 'provisioning', service_types: ['store'], kyc_status: 'pending' })).toEqual([
      { kind: 'welcome', available: false, reason: 'The store is not live yet' },
      { kind: 'verification', available: false, reason: 'The application is not approved' },
    ])
    expect(emailAvailability({ status: 'active', service_types: ['messaging'], kyc_status: 'approved' })[0]).toMatchObject({ available: false, reason: 'Not a store workspace' })
  })
})

describe('resendOwnerEmail', () => {
  it('welcome resends the store-live email', async () => {
    pool.query.mockResolvedValue({ rows: [owner] })
    expect(await resendOwnerEmail(TID, 'welcome')).toMatchObject({ ok: true, message: 'Welcome email sent to o@x.in' })
    expect(emails.sendStoreLiveEmail).toHaveBeenCalledWith({ email: 'o@x.in', name: 'O' }, { display_name: 'Acme', slug: 'acme', plan: 'pro' })
  })

  it('verification carries the payment link while the store waits for its first payment', async () => {
    pool.query.mockResolvedValue({ rows: [{ ...owner, status: 'awaiting_payment' }] })
    sub.currentSubscription.mockResolvedValue({ checkoutUrl: 'https://rzp.io/x' })
    expect((await resendOwnerEmail(TID, 'verification')).message).toContain('with the payment link')
    expect(emails.sendKycApprovedEmail).toHaveBeenCalledWith({ email: 'o@x.in', name: 'O' }, { display_name: 'Acme', slug: 'acme' }, 'https://rzp.io/x')
    pool.query.mockResolvedValue({ rows: [owner] })
    await resendOwnerEmail(TID, 'verification')
    expect(emails.sendKycApprovedEmail.mock.calls[1][2]).toBeNull()
  })

  it('refuses when it does not apply', async () => {
    pool.query.mockResolvedValue({ rows: [{ ...owner, status: 'provisioning' }] })
    expect(await resendOwnerEmail(TID, 'welcome')).toEqual({ ok: false, message: 'The store is not live yet' })
    expect(emails.sendStoreLiveEmail).not.toHaveBeenCalled()
  })
})

describe('retryProvisioning', () => {
  it('resumes, kicks the job and reports where it is', async () => {
    reg.resumeProvisioningJob.mockResolvedValue({ ok: true, resumedFrom: 'dns' })
    reg.getProvisioningJob.mockResolvedValue({ status: 'running', step: 'dns' })
    steps.advanceProvisioningJob.mockResolvedValue(undefined)
    expect(await retryProvisioning(TID, 'dns')).toMatchObject({ ok: true, message: 'Provisioning resumed from dns (now running at dns)' })
    expect(reg.resumeProvisioningJob).toHaveBeenCalledWith(TID, { fromStep: 'dns', legacySteps: ['legacy'] })
    expect(steps.advanceProvisioningJob).toHaveBeenCalledWith({ status: 'running', step: 'dns' }, 'provider')
  })

  it('passes the refusal through', async () => {
    reg.resumeProvisioningJob.mockResolvedValue({ ok: false, reason: 'no_failed_job', detail: 'Nothing failed' })
    expect(await retryProvisioning(TID)).toEqual({ ok: false, message: 'Nothing failed' })
  })
})

describe('extendTrial', () => {
  it('refuses lines on a live autopay subscription or not on trial', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'l', kind: 'store_plan', status: 'trial', sub_status: 'active' }] })
    expect((await extendTrial(TID, 'l', 3)).message).toContain('autopay')
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'l', kind: 'store_plan', status: 'active', sub_status: null }] })
    expect((await extendTrial(TID, 'l', 3)).message).toBe('That line is not on a trial')
    expect((await extendTrial(TID, 'l', 0)).ok).toBe(false)
  })

  it("moves a Showcase site's own trial with the line", async () => {
    const until = new Date('2026-12-10T00:00:00Z')
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 'l', kind: 'showcase_site', ref: 'site-1', status: 'trial', sub_status: 'created', trial_ends_at: new Date() }] })
      .mockResolvedValueOnce({ rows: [{ trial_ends_at: until }] })
      .mockResolvedValueOnce({ rows: [] })
    const r = await extendTrial(TID, 'l', 7)
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining('Trial extended by 7 days') })
    expect(pool.query.mock.calls[2][0]).toContain('UPDATE showcase_sites')
    expect(pool.query.mock.calls[2][1]).toEqual(['site-1', TID, until])
  })
})

describe('loadTenant360', () => {
  beforeEach(() => {
    reg.getTenant.mockResolvedValue({ id: TID, slug: 'acme', display_name: 'Acme', status: 'active', plan: 'pro', service_types: ['store'], created_at: '2026-11-01T00:00:00Z', region: 'ap-south-1' })
    reg.getTenantOwners.mockResolvedValue([{ id: 'o-1', email: 'o@x.in', name: 'O' }])
    reg.getKyc.mockResolvedValue({ status: 'approved', business_name: 'Acme Pvt', reviewed_at: '2026-11-02T00:00:00Z', reviewer_note: null })
    reg.listServiceApprovals.mockResolvedValue([{ service: 'messaging', status: 'pending' }])
    reg.getProvisioningJob.mockResolvedValue({ id: 'j-1', status: 'failed', step: 'dns', attempts: 3, last_error: 'boom', next_attempt_at: null, updated_at: '2026-11-03T00:00:00Z', created_at: '2026-11-03T00:00:00Z' })
    billing.billingOverview.mockResolvedValue({
      current: { status: 'active', interval: 'monthly', amountPaise: 99900, currentEnd: null, paymentMethod: 'upi' },
      monthlyPaise: 99900,
      lines: [{ id: 'l-1', kind: 'ad_free', label: 'Ad-free', status: 'trial', amountPaise: 10000, trialEndsAt: '2026-12-01T00:00:00Z' }],
    })
    wallet.getTenantWallet.mockResolvedValue({ balance: 50, minBalance: 100, currency: 'INR', ledger: [{ entry_type: 'debit', category: 'sms', amount: '1.5', note: null, occurred_at: '2026-11-04T00:00:00Z' }] })
    senders.listTenantSenders.mockResolvedValue([{ channel: 'whatsapp', audience: 'customer', sender: '+1', status: 'active' }])
    store.tenantConversations.mockResolvedValue([{ id: 'c-1' }])
    fleet.getFleet.mockResolvedValue({ tenants: { acme: { servers: [{ state: 'running' }, { state: 'stopped' }], pods: { ready: 3, total: 4 } } } })
    host.lookupTenantContextById.mockResolvedValue({ tenantId: TID })
    db.queryMany.mockResolvedValue([{ channel: 'sms', direction: 'outbound', to_number: '+91', kind: 'otp', status: 'sent', created_at: '2026-11-05T00:00:00Z' }])
    pool.query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM tenant_kyc')) return { rows: [{ owner_id: 'o-1', mobile: '+919876543210' }] }
      if (sql.includes('JOIN billing_subscriptions')) return { rows: [{ id: 'l-1' }] }
      if (sql.includes('JOIN owner_tenants')) return { rows: [owner] }
      return { rows: [] }
    })
  })

  it('assembles every section', async () => {
    const d = (await loadTenant360(TID))!
    expect(d.tenant).toMatchObject({ slug: 'acme', storeUrl: 'https://acme.jeffistores.in', adminUrl: 'https://admin-acme.jeffistores.in', plan: 'pro' })
    expect(d.owners).toEqual([{ id: 'o-1', email: 'o@x.in', name: 'O', phone: '+919876543210' }])
    expect(d.health).toMatchObject({ serversRunning: 1, podsReady: 3, podsTotal: 4, note: null })
    expect(d.provisioning).toMatchObject({ canRetry: true, job: { id: 'j-1', lastError: 'boom', attempts: 3 } })
    expect(d.billing.trials).toEqual([{ id: 'l-1', kind: 'ad_free', label: 'Ad-free', trialEndsAt: '2026-12-01T00:00:00Z', onSubscription: true }])
    expect(d.wallet).toMatchObject({ balance: 50, recent: [{ type: 'debit', category: 'sms', amount: 1.5 }] })
    expect(d.kyc).toMatchObject({ status: 'approved', businessName: 'Acme Pvt', approvals: [{ service: 'messaging', status: 'pending' }] })
    expect(d.numbers).toEqual([{ channel: 'whatsapp', audience: 'customer', sender: '+1', status: 'active' }])
    expect(d.recentMessages).toEqual([{ channel: 'sms', direction: 'outbound', to: '+91', kind: 'otp', status: 'sent', at: '2026-11-05T00:00:00.000Z' }])
    expect(d.emails.map(e => e.available)).toEqual([true, true])
  })

  it('unreachable parts show as unknown instead of failing', async () => {
    fleet.getFleet.mockRejectedValue(new Error('aws'))
    host.lookupTenantContextById.mockResolvedValue(null)
    wallet.getTenantWallet.mockRejectedValue(new Error('x'))
    billing.billingOverview.mockRejectedValue(new Error('x'))
    reg.getProvisioningJob.mockResolvedValue(null)
    const d = (await loadTenant360(TID))!
    expect(d.health).toMatchObject({ serversRunning: null, podsReady: null, note: expect.stringContaining("couldn't be read") })
    expect(d.recentMessages).toBeNull()
    expect(d.wallet).toBeNull()
    expect(d.billing).toEqual({ subscription: null, monthlyPaise: 0, lines: [], trials: [] })
    expect(d.provisioning).toEqual({ job: null, runStatus: null, progress: null, steps: [], canRetry: false })
  })

  it('null for a bad id or an unknown store', async () => {
    expect(await loadTenant360('nope')).toBeNull()
    reg.getTenant.mockResolvedValue(null)
    expect(await loadTenant360(TID)).toBeNull()
  })
})
