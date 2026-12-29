import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

const reg = vi.hoisted(() => ({
  controlPlanePool: vi.fn(),
  getTenant: vi.fn(),
  getTenantOwners: vi.fn(),
  purgeTenant: vi.fn(),
  hasService: (t: { service_types?: string[] | null }, s: string) => (t.service_types ?? ['store']).includes(s),
}))
vi.mock('@/lib/tenant-registry', () => reg)
vi.mock('@/lib/showcase/host', () => ({ showcaseHost: (slug: string) => `site-${slug}.shop.test` }))
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
const billing = vi.hoisted(() => ({ abandonPending: vi.fn(), cancelAll: vi.fn() }))
vi.mock('@controller/lib/billing/subscription', () => billing)
const rzp = vi.hoisted(() => ({ cancelSubscription: vi.fn() }))
vi.mock('@controller/lib/payments/razorpay-subscriptions', () => rzp)

import { DELETE_STEPS, deleteBlocker, deleteCustomer, deletePreview, purgeWouldErase } from '@controller/lib/customers/delete'
import { billRupeesSql } from '@controller/lib/overviews/ecom-platform'
import { PLATFORM_TENANT_ID } from '@/lib/tenant-registry/purge-rule'

const ID = '11111111-1111-4111-8111-111111111111'
const actor = { id: '22222222-2222-4222-8222-222222222222', email: 'ops@example.test' }

type Counts = Record<string, number | string>
const zero: Counts = { keys: 0, logins: 0, templates: 0, messages: 0, documents: 0, subscriptions: 0, domains: 0, invoices: 0, invoiced: 0, payments: 0, paid: 0, papers: 0, wallet: 0 }
type Unpaid = { id: string; razorpay_subscription_id: string }

/** A pool that answers the preview and records every step's statement; `fail` throws for the statement it matches.
 *  `unpaid`: the subscriptions the billing step finds halted or pending. */
function fakePool(
  o: { counts?: Counts; sites?: { slug: string; domains: string[] | null; enquiries?: string }[]; senders?: { channel: string; sender: string }[]; openLines?: boolean; unpaid?: Unpaid[]; fail?: RegExp } = {}
) {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (o.fail?.test(sql)) throw new Error('relation is locked')
    if (/FROM api_keys WHERE tenant_id = \$1 AND status <> 'revoked'\)/.test(sql)) return { rows: [{ ...zero, ...o.counts }] }
    if (/FROM showcase_sites s WHERE/.test(sql)) return { rows: o.sites ?? [] }
    if (/^SELECT channel, sender/.test(sql)) return { rows: o.senders ?? [] }
    if (/SELECT 1 FROM billing_lines/.test(sql)) return { rows: [], rowCount: o.openLines ? 1 : 0 }
    if (/SELECT id, razorpay_subscription_id FROM billing_subscriptions/.test(sql)) return { rows: o.unpaid ?? [], rowCount: (o.unpaid ?? []).length }
    if (/DELETE FROM tenant_custom_domains/.test(sql)) return { rows: [{ sites: (o.sites ?? []).length, domains: 1 }] }
    if (/DELETE FROM template_asset/.test(sql)) return { rows: [{ n: 4 }] }
    if (/DELETE FROM bulk_job_items/.test(sql)) return { rows: [{ messages: 9, documents: 2 }] }
    return { rows: [], rowCount: 1 }
  })
  reg.controlPlanePool.mockReturnValue({ query })
  return query
}

const tenant = (over: Record<string, unknown> = {}) => ({ id: ID, slug: 'acme-site', display_name: 'Acme', status: 'active', kind: 'store', service_types: ['showcase'], store_request: null, ...over })
const summaries = () => audit.controllerAudit.mock.calls.map(c => (c[0] as { summary: string }).summary)

beforeEach(() => {
  vi.clearAllMocks()
  reg.getTenant.mockResolvedValue(tenant())
  reg.getTenantOwners.mockResolvedValue([{ email: 'owner@example.test', name: 'Owner' }])
  reg.purgeTenant.mockResolvedValue({ ok: true, deletedBackups: 0 })
  billing.abandonPending.mockResolvedValue(0)
  billing.cancelAll.mockResolvedValue(undefined)
  rzp.cancelSubscription.mockResolvedValue({ status: 'cancelled', endsAt: null })
})

describe('deleteBlocker', () => {
  it('leaves stores, Jeffi Stores and the platform to their own flows', () => {
    expect(deleteBlocker({ id: PLATFORM_TENANT_ID, service_types: ['messaging'] })).toBe('platform')
    expect(deleteBlocker({ id: ID, kind: 'flagship', service_types: ['store'] })).toBe('flagship')
    expect(deleteBlocker({ id: ID, service_types: null })).toBe('store')
    expect(deleteBlocker({ id: ID, service_types: ['showcase', 'store'] })).toBe('store')
    expect(deleteBlocker({ id: ID, service_types: ['showcase'], store_request: 'provisioning' })).toBe('storeBuilding')
  })

  it.each([[['showcase']], [['messaging']], [['documents']], [['messaging', 'documents']]])('deletes a customer with %j alone', services => {
    expect(deleteBlocker({ id: ID, service_types: services, store_request: 'pending_approval' })).toBeNull()
  })
})

describe('deletePreview', () => {
  it('is null for an unknown customer', async () => {
    reg.getTenant.mockResolvedValue(null)
    expect(await deletePreview(ID)).toBeNull()
  })

  it('names what goes and what stays', async () => {
    fakePool({
      counts: { keys: 2, logins: 1, templates: 3, messages: 40, documents: 5, subscriptions: 1, invoices: 2, invoiced: '1180.00', payments: 3, paid: '1500.5', papers: 2, wallet: '320.40' },
      sites: [{ slug: 'acme', domains: ['acme.example'], enquiries: '4' }],
      senders: [{ channel: 'sms', sender: 'ACMESH' }],
    })
    const p = await deletePreview(ID)
    expect(p).toMatchObject({
      slug: 'acme-site',
      blocker: null,
      closed: false,
      goes: { sites: [{ slug: 'acme', host: 'site-acme.shop.test', domains: ['acme.example'], enquiries: 4 }], subscriptions: 1, keys: 2, logins: 1, templates: 3, numbers: ['sms: ACMESH'], messages: 40, documents: 5 },
      stays: { invoices: 2, invoicedInr: 1180, payments: 3, paidInr: 1500.5, domains: 0, papers: 2 },
      walletInr: 320.4,
      recordGoes: false,
      pending: true,
    })
  })

  it('lets the record go when nothing has to be kept', async () => {
    fakePool()
    expect(await deletePreview(ID)).toMatchObject({ recordGoes: true, pending: true })
  })

  it('has nothing pending once a run closed it and only kept rows remain', async () => {
    reg.getTenant.mockResolvedValue(tenant({ status: 'terminated' }))
    fakePool({ counts: { invoices: 1, invoiced: 590 } })
    expect(await deletePreview(ID)).toMatchObject({ closed: true, recordGoes: false, pending: false })
  })

  it('a bought domain keeps the record', async () => {
    fakePool({ counts: { domains: 1 } })
    expect(await deletePreview(ID)).toMatchObject({ recordGoes: false, stays: { domains: 1 } })
  })

  it('counts stored logins as left to delete; tax and identity papers stay with a kept record but keep none on their own', async () => {
    reg.getTenant.mockResolvedValue(tenant({ status: 'terminated' }))
    fakePool({ counts: { invoices: 1, invoiced: 590, logins: 1, papers: 2 } })
    expect(await deletePreview(ID)).toMatchObject({ recordGoes: false, pending: true, goes: { logins: 1 }, stays: { papers: 2 } })
    fakePool({ counts: { invoices: 1, invoiced: 590, papers: 2 } })
    expect(await deletePreview(ID)).toMatchObject({ recordGoes: false, pending: false })
    fakePool({ counts: { papers: 2 } })
    expect(await deletePreview(ID)).toMatchObject({ recordGoes: true, pending: true })
  })

  it("adds payments up in rupees, each charge at its own currency and rate", async () => {
    const query = fakePool()
    await deletePreview(ID)
    const sql = query.mock.calls.map(c => c[0] as string).find(s => /AS paid/.test(s))!
    expect(sql).toContain(`sum(${billRupeesSql('c.amount_paise - c.refunded_paise', 'c')})`)
    expect(sql).not.toContain('/ 100.0')
  })
})

describe('purgeWouldErase', () => {
  it('is true for a customer without a store that keeps payments, false for a store or an empty one', async () => {
    fakePool({ counts: { payments: 1, paid: 99 } })
    expect(await purgeWouldErase(ID)).toBe(true)
    reg.getTenant.mockResolvedValue(tenant({ service_types: ['store'] }))
    expect(await purgeWouldErase(ID)).toBe(false)
    reg.getTenant.mockResolvedValue(tenant())
    fakePool()
    expect(await purgeWouldErase(ID)).toBe(false)
    reg.getTenant.mockResolvedValue(null)
    expect(await purgeWouldErase(ID)).toBe(false)
  })
})

describe('deleteCustomer', () => {
  it('refuses an unknown customer and a store', async () => {
    reg.getTenant.mockResolvedValue(null)
    expect(await deleteCustomer(ID, { actor })).toEqual({ ok: false, error: 'notFound' })
    reg.getTenant.mockResolvedValue(tenant({ service_types: ['store'] }))
    const query = fakePool()
    expect(await deleteCustomer(ID, { actor })).toEqual({ ok: false, error: 'blocked', blocker: 'store' })
    expect(query.mock.calls.some(c => /UPDATE tenants/.test(c[0]))).toBe(false)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('needs the wallet amount ticked when money is left', async () => {
    const query = fakePool({ counts: { wallet: 250, payments: 1, paid: 250 } })
    expect(await deleteCustomer(ID, { actor })).toEqual({ ok: false, error: 'walletNotAcknowledged' })
    expect(await deleteCustomer(ID, { actor, walletAckInr: 200 })).toEqual({ ok: false, error: 'walletNotAcknowledged' })
    expect(query.mock.calls.some(c => /UPDATE tenants/.test(c[0]))).toBe(false)
    expect(await deleteCustomer(ID, { actor, walletAckInr: 250 })).toMatchObject({ ok: true, recordRemoved: false })
  })

  // Live lacks many of our foreign keys: what they would take along has to be named.
  it('names every table whose rows hang on a site', async () => {
    const query = fakePool({ sites: [{ slug: 'acme', domains: null }] })
    await deleteCustomer(ID, { actor })
    const sql = query.mock.calls.map(c => c[0] as string).find(q => /DELETE FROM showcase_sites/.test(q))!
    const keys = readFileSync(path.resolve(__dirname, '../../../../showcase-service/database/platform-only/foreign-keys.sql'), 'utf8')
    const hang = [...keys.matchAll(/ALTER TABLE ONLY public\.(\w+)\s+ADD CONSTRAINT \w+ FOREIGN KEY \([\w, ]+\) REFERENCES public\.showcase_(?:sites|sessions)\([\w, ]+\) ON DELETE CASCADE/g)].map(k => k[1])
    expect(hang.length).toBeGreaterThan(3)
    expect(hang.filter(t => !sql.includes(`DELETE FROM ${t} WHERE site_id IN`))).toEqual([])
  })

  it('runs every step in order, ends the subscription, keeps the record and logs start and end', async () => {
    const query = fakePool({ counts: { invoices: 1, invoiced: 590, payments: 1, paid: 590 }, sites: [{ slug: 'acme', domains: null }], openLines: true })
    const r = await deleteCustomer(ID, { actor })
    expect(r).toMatchObject({ ok: true, steps: [...DELETE_STEPS], recordRemoved: false, removed: { sites: 1, templates: 4, messages: 9, documents: 2 } })
    expect(billing.cancelAll).toHaveBeenCalledWith(ID, { email: 'owner@example.test', name: 'Owner' })
    expect(reg.purgeTenant).not.toHaveBeenCalled()
    const sql = query.mock.calls.map(c => c[0] as string)
    const at = (re: RegExp) => sql.findIndex(s => re.test(s))
    expect(at(/UPDATE tenants SET status = 'terminated'/)).toBeLessThan(at(/DELETE FROM tenant_custom_domains/))
    expect(at(/UPDATE api_keys SET status = 'revoked'/)).toBeGreaterThan(-1)
    expect(sql.some(s => /DELETE FROM (platform_invoices|billing_charges|wallet_ledger|tenant_wallets)/.test(s))).toBe(false)
    expect(summaries()).toEqual(['Started deleting acme-site', 'Deleted acme-site'])
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ actorId: actor.id, actorEmail: actor.email, action: 'delete', entityType: 'tenant', entityId: ID })
  })

  it('leaves the subscription alone when none is running', async () => {
    fakePool({ counts: { payments: 1, paid: 10 } })
    await deleteCustomer(ID, { actor })
    expect(billing.cancelAll).not.toHaveBeenCalled()
    expect(billing.abandonPending).toHaveBeenCalledWith(ID)
    expect(rzp.cancelSubscription).not.toHaveBeenCalled()
  })

  it('after cancelAll, cancels at once every subscription whose payment failed, the pending one cancelAll set to end at its cycle end too', async () => {
    billing.cancelAll.mockResolvedValue({ status: 'cancelled', endsAt: null, quote: { current: { id: 'bs-cur', status: 'pending', currentEnd: null } } })
    const unpaid = [{ id: 'bs-halted', razorpay_subscription_id: 'sub_halted' }, { id: 'bs-cur', razorpay_subscription_id: 'sub_cur' }]
    const query = fakePool({ counts: { payments: 1, paid: 10 }, openLines: true, unpaid })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: true, removed: { subscriptionEnded: 1, unpaidCancelled: 2 } })
    expect(rzp.cancelSubscription.mock.calls).toEqual([['sub_halted', { cancelAtCycleEnd: false }], ['sub_cur', { cancelAtCycleEnd: false }]])
    expect(billing.cancelAll.mock.invocationCallOrder[0]).toBeLessThan(rzp.cancelSubscription.mock.invocationCallOrder[0])
    const select = query.mock.calls.find(c => /FROM billing_subscriptions/.test(c[0]))!
    expect(select[0]).toContain("status IN ('halted', 'pending')")
    expect(select[1]).toEqual([ID])
    // Marked as the cancellation's webhook leaves it, so a second run doesn't ask Razorpay again.
    const marked = query.mock.calls.filter(c => /UPDATE billing_subscriptions SET status = 'cancelled', is_current = false/.test(c[0]))
    expect(marked.map(c => c[1])).toEqual([['bs-halted'], ['bs-cur']])
  })

  it('stops at billing when Razorpay refuses the cancellation, and a second run retries it', async () => {
    rzp.cancelSubscription.mockRejectedValueOnce(new Error('Razorpay refused the cancellation'))
    const unpaid = [{ id: 'bs-halted', razorpay_subscription_id: 'sub_halted' }]
    const query = fakePool({ counts: { payments: 1, paid: 10 }, unpaid })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: false, error: 'stepFailed', step: 'billing', steps: ['close'], message: 'Razorpay refused the cancellation' })
    expect(query.mock.calls.some(c => /UPDATE billing_subscriptions/.test(c[0]))).toBe(false)
    expect(summaries()).toEqual(['Started deleting acme-site', 'Deleting acme-site stopped at billing'])

    reg.getTenant.mockResolvedValue(tenant({ status: 'terminated' }))
    fakePool({ counts: { payments: 1, paid: 10 }, unpaid })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: true })
    expect(rzp.cancelSubscription).toHaveBeenCalledTimes(2)
  })

  it('ends the trial lines after cancelAll, so a finished run reads as finished', async () => {
    const query = fakePool({ counts: { payments: 1, paid: 10 }, openLines: true })
    await deleteCustomer(ID, { actor })
    const at = query.mock.calls.findIndex(c => /UPDATE billing_lines SET status = 'ended'.*WHERE tenant_id = \$1 AND status = 'trial'/.test(c[0]))
    expect(at).toBeGreaterThan(-1)
    expect(query.mock.calls[at][1]).toEqual([ID])
    expect(billing.cancelAll.mock.invocationCallOrder[0]).toBeLessThan(query.mock.invocationCallOrder[at])
  })

  it('deletes the stored logins of connected services with the keys, and keeps the tax and identity papers', async () => {
    const query = fakePool({ counts: { payments: 1, paid: 10 } })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: true, removed: { logins: 2 } })
    const sql = query.mock.calls.map(c => c[0] as string)
    expect(sql).toContain('DELETE FROM tenant_integration_credentials WHERE tenant_id = $1')
    expect(sql).toContain('DELETE FROM tenant_social_accounts WHERE tenant_id = $1')
    expect(sql.some(s => /(DELETE FROM|UPDATE) (tenant_kyc|tenant_compliance_documents)\b/.test(s))).toBe(false)
  })

  it('purges the record too when nothing has to be kept', async () => {
    fakePool()
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: true, recordRemoved: true, removed: { record: 1 } })
    expect(reg.purgeTenant).toHaveBeenCalledWith(ID)
  })

  it('stops at a failing step, logs where, and a second run finishes', async () => {
    fakePool({ counts: { payments: 1, paid: 10 }, fail: /DELETE FROM template_asset/ })
    const r = await deleteCustomer(ID, { actor })
    expect(r).toMatchObject({ ok: false, error: 'stepFailed', step: 'templates', steps: ['close', 'billing', 'sites', 'keys'] })
    expect(summaries()).toEqual(['Started deleting acme-site', 'Deleting acme-site stopped at templates'])

    audit.controllerAudit.mockClear()
    reg.getTenant.mockResolvedValue(tenant({ status: 'terminated' }))
    fakePool({ counts: { templates: 4, payments: 1, paid: 10 } })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: true })
    expect(summaries()).toEqual(['Resumed deleting acme-site', 'Deleted acme-site'])
  })

  it('reports a refused purge as a stopped run', async () => {
    fakePool()
    reg.purgeTenant.mockResolvedValue({ ok: false, error: 'Its servers are still running; deprovision it first' })
    expect(await deleteCustomer(ID, { actor })).toMatchObject({ ok: false, error: 'stepFailed', step: 'record' })
  })
})
