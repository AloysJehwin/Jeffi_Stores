// @vitest-environment node
//
// DB-backed (jeffi_test): a payment a shopper recorded in a German store whose plan sells no Finance. Its order staff
// see it on the order and confirm it, through the real routes; the same staff in an Indian store may not.
import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { TenantContext } from '@/lib/tenancy/tenant-context'

// No mail leaves the test.
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async () => ({ messageId: 'test' }) }))

const INDIA = { store_country: 'IN', store_currency: 'INR', store_time_zone: 'Asia/Kolkata' }
const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
const PAYPAL = { id: 'paypal-test', type: 'paypal', name: 'PayPal', payee: { account: 'pay@brezel.test' }, link: '', qrUrl: '', instructions: '', requireReference: true, requireScreenshot: false }

describe.skipIf(!API_DB_ENABLED)('payments shoppers recorded (real DB)', () => {
  const sfx = uniqueSuffix()
  const tenantIds: string[] = []
  let orderId = ''
  let proofId = ''
  let before: { key: string; value: string | null }[] = []
  let db: typeof import('@/lib/shared/db')
  let auth: typeof import('@/lib/auth/auth-sessions')
  let runWithTenantContext: typeof import('@/lib/tenancy/tenant-context').runWithTenantContext
  let list: (req: any) => Promise<Response>
  let decide: (req: any, ctx: any) => Promise<Response>

  /** The store these settings make: a new tenant each time, since every cache is per tenant. */
  async function openStore(region: typeof INDIA): Promise<TenantContext> {
    for (const [key, value] of Object.entries(region)) {
      await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
    }
    const tenantId = randomUUID()
    const slug = `recorded-${sfx}-${region.store_country.toLowerCase()}`
    await db.query(`INSERT INTO tenants (id, slug, display_name, status, service_types, country) VALUES ($1, $2, 'Brezel Haus', 'active', '{store}'::text[], $3)`, [tenantId, slug, region.store_country])
    tenantIds.push(tenantId)
    const url = new URL(process.env.DATABASE_URL!)
    return {
      tenantId, slug, displayName: 'Brezel Haus', plan: null,
      infra: { rdsEndpoint: url.hostname, rdsDb: url.pathname.slice(1), rdsPort: Number(url.port || 5432), dbSecretRef: null, iamAuth: false, s3Bucket: null, region: 'us-east-1' },
    }
  }

  async function call(store: TenantContext, scopes: string[], body?: unknown, query = `?orderId=${orderId}`) {
    const { sid } = await makeAdminSession(auth, FIXTURES.adminId, scopes, 'admin')
    const req = await apiRequest(body ? 'POST' : 'GET', `http://localhost/api/admin/payments/bank-transfer${body ? `/${proofId}/decide` : query}`, { sid, body })
    const res = await runWithTenantContext({ ...store }, () => (body ? decide(req, { params: Promise.resolve({ proofId }) }) : list(req)))
    return { status: res.status, body: await res.json() }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    auth = await import('@/lib/auth/auth-sessions')
    ;({ runWithTenantContext } = await import('@/lib/tenancy/tenant-context'))
    list = (await import('@admin/app/api/(admin)/admin/payments/bank-transfer/route')).GET
    decide = (await import('@admin/app/api/(admin)/admin/payments/bank-transfer/[proofId]/decide/route')).POST
    before = (await db.query(`SELECT key, value FROM site_settings WHERE key = ANY($1)`, [Object.keys(INDIA)])).rows as typeof before

    orderId = (await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, user_id, customer_name, customer_email, status, payment_status, payment_mode, subtotal, total_amount, currency, created_at)
       VALUES ($1, $2, 'Lena Vogel', 'lena@jeffi.test', 'confirmed', 'pending', 'manual_method', 79.9, 87.4, 'EUR', now() - interval '5 days') RETURNING id`,
      [`REC-${sfx}`, FIXTURES.customerId]
    ))!.id
    proofId = (await db.queryOne<{ id: string }>(
      `INSERT INTO bank_transfer_proofs (order_id, utr, amount, paid_on, method, currency) VALUES ($1, $2, 87.4, CURRENT_DATE - 2, $3, 'EUR') RETURNING id`,
      [orderId, `REF${sfx}`, JSON.stringify(PAYPAL)]
    ))!.id
  })

  afterAll(async () => {
    await db.query(`DELETE FROM site_settings WHERE key = ANY($1)`, [Object.keys(INDIA)])
    for (const s of before) await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [s.key, s.value])
    await db.query(`DELETE FROM tenant_transactions WHERE tenant_id = ANY($1::uuid[])`, [tenantIds])
    await db.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenantIds])
    for (const table of ['bank_transfer_proofs', 'payments', 'order_status_history']) await db.query(`DELETE FROM ${table} WHERE order_id = $1`, [orderId])
    await db.query(`DELETE FROM orders WHERE id = $1`, [orderId])
    await endPool()
  })

  it('stays with Finance in India', async () => {
    const store = await openStore(INDIA)
    expect((await call(store, ['orders:write'])).status).toBe(403)
    expect((await call(store, ['orders:write'], { action: 'approve' })).status).toBe(403)
    expect(await call(store, ['financial:read'])).toMatchObject({ status: 200, body: { total: 1, decideScope: 'financial:write' } })
  })

  it('is confirmed by the order staff of a store abroad', async () => {
    const store = await openStore(GERMANY)
    expect(await call(store, ['orders:read'])).toMatchObject({
      status: 200,
      body: { total: 1, decideScope: 'orders:write', items: [{ id: proofId, utr: `REF${sfx}`, method: { name: 'PayPal' } }] },
    })
    // Every order's payments at once are Finance's, and reading an order confirms nothing.
    expect((await call(store, ['orders:write'], undefined, '')).status).toBe(403)
    expect((await call(store, ['orders:read'], { action: 'approve' })).status).toBe(403)

    expect(await call(store, ['orders:write'], { action: 'approve' })).toEqual({ status: 200, body: { success: true, status: 'approved' } })
    // Its money came in on the day the customer paid, two days before it was confirmed.
    expect(await db.queryOne(
      `SELECT o.payment_status, (o.paid_at AT TIME ZONE 'Europe/Berlin')::date = p.paid_on AS on_the_day FROM orders o JOIN bank_transfer_proofs p ON p.order_id = o.id WHERE o.id = $1`, [orderId]
    )).toEqual({ payment_status: 'paid', on_the_day: true })
    expect(await db.queryOne(`SELECT currency, amount::float8 AS amount, status FROM payments WHERE order_id = $1`, [orderId])).toEqual({ currency: 'EUR', amount: 87.4, status: 'completed' })
  }, 30_000)
})
