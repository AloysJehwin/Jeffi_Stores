// @vitest-environment node
//
// DB-backed (jeffi_test) deleting of a customer without a store (controller lib/customers/delete.ts): a subscription
// whose payment failed is cancelled at Razorpay at once (a refusal stops the step, the next run finishes it), a pending
// one too after cancelAll set it to end at its cycle end, trial lines end so a finished run reads as finished,
// payments in another currency add up in rupees at their own rate, stored logins go and tax papers stay. The daily
// billing sweep then leaves the closed workspace's lines alone. The Razorpay SDK is a fake (no network); emails,
// invoices, provisioning and the audit log are stubbed. Every SQL statement runs against jeffi_test.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const rz = vi.hoisted(() => ({
  cancelled: [] as { id: string; cancel_at_cycle_end: number }[],
  api: {
    plans: { create: vi.fn(async () => ({ id: `plan_cdel_${Math.random().toString(36).slice(2, 8)}` })) },
    subscriptions: {
      create: vi.fn(async () => {
        const id = `sub_cdel_${Math.random().toString(36).slice(2, 10)}`
        return { id, short_url: `https://rzp.test/${id}` }
      }),
      // The SDK takes a boolean and sends cancel_at_cycle_end=1 when true.
      cancel: vi.fn(async (id: string, atCycleEnd: boolean) => (rz.cancelled.push({ id, cancel_at_cycle_end: atCycleEnd ? 1 : 0 }), { status: 'cancelled' })),
      fetch: vi.fn(async () => ({})),
    },
    payments: { refund: vi.fn(async () => ({ id: 'rfnd_cdel' })) },
    invoices: { all: vi.fn(async () => ({ items: [] })) },
  },
}))
vi.mock('@/lib/payments/razorpay', async orig => ({ ...((await orig()) as object), getCentralRazorpay: async () => rz.api }))
vi.mock('@/lib/billing/platform-invoice', () => ({ issuePlatformInvoiceLater: vi.fn(), issuePlatformInvoice: vi.fn() }))
vi.mock('@/lib/shared/ecom-emails', async orig => {
  const mod = (await orig()) as Record<string, unknown>
  return Object.fromEntries(Object.entries(mod).map(([k, v]) => [k, typeof v === 'function' ? vi.fn().mockResolvedValue(undefined) : v]))
})
vi.mock('@controller/lib/provisioning/trigger', () => ({ triggerProvisioning: vi.fn().mockResolvedValue({ ok: true }), resolveRestoreKey: vi.fn() }))
vi.mock('@controller/lib/provisioning/start-store', () => ({ startStoreIfReady: vi.fn(), startStore: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn().mockResolvedValue(undefined) }))

const DAY = 86_400_000

describe.skipIf(!API_DB_ENABLED)('deleting a customer without a store (real DB)', () => {
  let cp: any
  let del: typeof import('@controller/lib/customers/delete')
  let sweep: typeof import('@controller/lib/billing/sweep')
  const tag = crypto.randomBytes(3).toString('hex')
  const actor = { id: null, email: `ops-${tag}@jeffi.test` }
  const ownerId = crypto.randomUUID()
  // A: a site paid on a halted subscription, a second site in its trial, logins, papers, payments in two currencies.
  const tenantA = crypto.randomUUID()
  const subA = crypto.randomUUID()
  const rzpA = `sub_cdel_a_${tag}`
  const paidSite = { id: crypto.randomUUID(), slug: `cdel-paid-${tag}` }
  const trialSite = { id: crypto.randomUUID(), slug: `cdel-trial-${tag}` }
  // B: a site paid on a subscription whose last charge is being retried (pending).
  const tenantB = crypto.randomUUID()
  const subB = crypto.randomUUID()
  const rzpB = `sub_cdel_b_${tag}`
  const siteB = { id: crypto.randomUUID(), slug: `cdel-b-${tag}` }
  const tenants = [tenantA, tenantB]

  const subRow = async (id: string) => (await cp.query(`SELECT status, is_current FROM billing_subscriptions WHERE id = $1`, [id])).rows[0]
  const count = async (table: string, tenantId: string) => (await cp.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [tenantId])).rows[0].n

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    del = await import('@controller/lib/customers/delete')
    sweep = await import('@controller/lib/billing/sweep')

    await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, 'Delete Test Owner')`, [ownerId, `cdel-${tag}@jeffi.test`])
    for (const [id, slug] of [[tenantA, `cdel-a-${tag}`], [tenantB, `cdel-b-${tag}`]])
      await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Delete Test', 'active', '{showcase}'::text[])`, [id, slug])
    for (const [id, tenantId, rzp, status] of [[subA, tenantA, rzpA, 'halted'], [subB, tenantB, rzpB, 'pending']])
      await cp.query(
        `INSERT INTO billing_subscriptions (id, tenant_id, razorpay_subscription_id, mode, status, is_current, amount_paise, lines, current_start, current_end)
         VALUES ($1, $2, $3, 'test', $4, true, 20000, '[{"kind":"showcase_site","ref":"","label":"Showcase site","amountPaise":20000}]', $5, $6)`,
        [id, tenantId, rzp, status, new Date(Date.now() - 20 * DAY), new Date(Date.now() + 10 * DAY)]
      )
    for (const [site, tenantId, trialEnds] of [[paidSite, tenantA, -DAY], [trialSite, tenantA, 3 * DAY], [siteB, tenantB, -DAY]] as const)
      await cp.query(
        `INSERT INTO showcase_sites (id, tenant_id, owner_id, slug, status, page, published_at, trial_ends_at, paid_until)
         VALUES ($1, $2, $3, $4, 'live', '{}'::jsonb, now(), $5, $5)`,
        [site.id, tenantId, ownerId, site.slug, new Date(Date.now() + trialEnds)]
      )
    await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, subscription_id) VALUES ($1, 'showcase_site', $2, 20000, 'active', $3)`, [tenantA, paidSite.id, subA])
    await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, trial_ends_at) VALUES ($1, 'showcase_site', $2, 20000, 'trial', now() + interval '3 days')`, [tenantA, trialSite.id])
    await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, subscription_id) VALUES ($1, 'showcase_site', $2, 20000, 'active', $3)`, [tenantB, siteB.id, subB])
    // $49 at ₹85 and ₹299 of which ₹100 was refunded: ₹4,165 + ₹199.
    await cp.query(
      `INSERT INTO billing_charges (tenant_id, subscription_id, razorpay_payment_id, amount_paise, refunded_paise, currency, inr_rate)
       VALUES ($1, $2, $3, 4900, 0, 'USD', 85), ($1, $2, $4, 29900, 10000, 'INR', 1)`,
      [tenantA, subA, `pay_cdel_a1_${tag}`, `pay_cdel_a2_${tag}`]
    )
    await cp.query(`INSERT INTO billing_charges (tenant_id, subscription_id, razorpay_payment_id, amount_paise) VALUES ($1, $2, $3, 20000)`, [tenantB, subB, `pay_cdel_b_${tag}`])
    for (const name of ['Lead A', 'Lead B', 'Lead C']) await cp.query(`INSERT INTO showcase_leads (site_id, name) VALUES ($1, $2)`, [paidSite.id, name])
    await cp.query(`INSERT INTO tenant_integration_credentials (tenant_id, provider, config_enc) VALUES ($1, 'google_merchant', 'enc')`, [tenantA])
    await cp.query(`INSERT INTO tenant_social_accounts (tenant_id, provider, access_token_enc) VALUES ($1, 'facebook', 'enc')`, [tenantA])
    await cp.query(`INSERT INTO tenant_kyc (tenant_id, owner_id) VALUES ($1, $2)`, [tenantA, ownerId])
    await cp.query(`INSERT INTO tenant_compliance_documents (owner_id, tenant_id, category, doc_type, s3_key) VALUES ($1, $2, 'General', 'fssai', $3)`, [ownerId, tenantA, `kyc/${ownerId}/fssai/doc.pdf`])
  })

  afterAll(async () => {
    for (const table of ['billing_charges', 'billing_lines', 'billing_subscriptions', 'tenant_integration_credentials', 'tenant_social_accounts', 'tenant_kyc', 'tenant_compliance_documents'])
      await cp.query(`DELETE FROM ${table} WHERE tenant_id = ANY($1::uuid[])`, [tenants]).catch(() => {})
    await cp.query(`DELETE FROM showcase_sites WHERE id = ANY($1::uuid[])`, [[paidSite.id, trialSite.id, siteB.id]]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenants]).catch(() => {})
    await cp.query(`DELETE FROM owners WHERE id = $1`, [ownerId]).catch(() => {})
    await endPool()
  })

  it('names enquiries and logins under what goes, papers and payments in rupees under what stays', async () => {
    const p = (await del.deletePreview(tenantA))!
    expect(p.goes.sites.find(s => s.slug === paidSite.slug)?.enquiries).toBe(3)
    expect(p.goes.sites.find(s => s.slug === trialSite.slug)?.enquiries).toBe(0)
    expect(p).toMatchObject({ blocker: null, recordGoes: false, goes: { subscriptions: 2, logins: 2 }, stays: { payments: 2, paidInr: 4364, papers: 2 } })
  })

  it('cancels the halted subscription at once; a refusal stops the step and the next run finishes', async () => {
    rz.api.subscriptions.cancel.mockRejectedValueOnce(new Error('The subscription could not be cancelled'))
    expect(await del.deleteCustomer(tenantA, { actor })).toMatchObject({ ok: false, error: 'stepFailed', step: 'billing', steps: ['close'] })
    expect(await subRow(subA)).toEqual({ status: 'halted', is_current: true })

    expect(await del.deleteCustomer(tenantA, { actor })).toMatchObject({ ok: true, recordRemoved: false })
    expect(rz.cancelled.filter(c => c.id === rzpA)).toEqual([{ id: rzpA, cancel_at_cycle_end: 0 }])
    expect(await subRow(subA)).toEqual({ status: 'cancelled', is_current: false })
    const lines = (await cp.query(`SELECT ref, status FROM billing_lines WHERE tenant_id = $1 ORDER BY ref`, [tenantA])).rows
    expect(lines.map((l: { status: string }) => l.status)).toEqual(['ended', 'ended'])

    expect((await cp.query(`SELECT count(*)::int AS n FROM showcase_leads WHERE site_id = $1`, [paidSite.id])).rows).toEqual([{ n: 0 }])

    // Logins went with the keys; the papers and payments stay with the closed record.
    expect(await count('tenant_integration_credentials', tenantA)).toBe(0)
    expect(await count('tenant_social_accounts', tenantA)).toBe(0)
    expect(await count('tenant_kyc', tenantA)).toBe(1)
    expect(await count('tenant_compliance_documents', tenantA)).toBe(1)
    expect(await del.deletePreview(tenantA)).toMatchObject({
      closed: true,
      pending: false,
      goes: { sites: [], subscriptions: 0, logins: 0 },
      stays: { payments: 2, paidInr: 4364, papers: 2 },
    })

    // Pressed again, Razorpay is not asked twice.
    const asked = rz.api.subscriptions.cancel.mock.calls.length
    expect(await del.deleteCustomer(tenantA, { actor })).toMatchObject({ ok: true })
    expect(rz.api.subscriptions.cancel.mock.calls.length).toBe(asked)
  })

  it('cancels a pending subscription at once after cancelAll set it to end at its cycle end, and reads as finished', async () => {
    expect(await del.deleteCustomer(tenantB, { actor })).toMatchObject({ ok: true, recordRemoved: false })
    expect(rz.cancelled.filter(c => c.id === rzpB)).toEqual([
      { id: rzpB, cancel_at_cycle_end: 1 },
      { id: rzpB, cancel_at_cycle_end: 0 },
    ])
    expect(await subRow(subB)).toEqual({ status: 'cancelled', is_current: false })
    expect((await cp.query(`SELECT status FROM billing_lines WHERE tenant_id = $1`, [tenantB])).rows).toEqual([{ status: 'ending' }])
    expect(await del.deletePreview(tenantB)).toMatchObject({ closed: true, pending: false })
  })

  it("the billing sweep sends no trial notice for a deleted customer's lines and ends none", async () => {
    // Lines left from before trial lines ended on delete: one due a reminder, one whose trial is over.
    const remind = (await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, trial_ends_at) VALUES ($1, 'showcase_site', $2, 20000, 'trial', now() + interval '1 day') RETURNING id`, [tenantA, crypto.randomUUID()])).rows[0].id
    const over = (await cp.query(`INSERT INTO billing_lines (tenant_id, kind, ref, amount_paise, status, trial_ends_at) VALUES ($1, 'showcase_site', $2, 20000, 'trial', now() - interval '1 hour') RETURNING id`, [tenantA, crypto.randomUUID()])).rows[0].id
    await sweep.runBillingSweep()
    const rows = (await cp.query(`SELECT id, status, last_notice FROM billing_lines WHERE id = ANY($1::uuid[]) ORDER BY trial_ends_at DESC`, [[remind, over]])).rows
    expect(rows).toEqual([
      { id: remind, status: 'trial', last_notice: null },
      { id: over, status: 'trial', last_notice: null },
    ])
  })
})
