// @vitest-environment node
//
// DB-backed (jeffi_test): refunds staff record by hand ("Refunded another way") on the owner's rows (control plane,
// tenant_transactions), where the owner portal reads a sale's status and its "Refunded" filter. Money paid straight to the
// store shows as refunded, first in part and then in full, on each payment's own row and once per refund. A gateway's
// payment waits for the gateway's own notice, and cash on delivery stays as it is.
import { randomUUID } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// No mail leaves the test.
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: async () => ({ messageId: 'test' }) }))

describe.skipIf(!API_DB_ENABLED)('refunds recorded by hand, on the owner’s rows (real DB)', () => {
  const sfx = uniqueSuffix()
  const [tenantId, otherId] = [randomUUID(), randomUUID()]
  const slug = `hand-${sfx}`
  const ids: string[] = []
  let staff: { sid: string; id: string }
  let db: typeof import('@/lib/shared/db')
  let refunds: typeof import('@/lib/payments/refund')
  let settlement: typeof import('@/lib/payments/route-settlement')
  let refundRoute: (req: any, ctx: any) => Promise<Response>
  let runWithTenantContext: typeof import('@/lib/tenancy/tenant-context').runWithTenantContext

  const typeOrder = async (what: string, total: number, payment = 'paid') => {
    const number = `HAND-${what}-${sfx}`
    const order = await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, currency, customer_name)
       VALUES ($1, 'cancelled', $2, 'online', $3, $3, 'EUR', 'Lena Vogel') RETURNING id`,
      [number, payment, total]
    )
    ids.push(order!.id)
    return { id: order!.id, number }
  }
  /** A payment of the order, and the owner's row it wrote when it came in (`gateway`: the payment's, `row`: the owner's row's). */
  const pay = async (order: { id: string; number: string }, amount: number, gateway: string, { row = gateway, ref = order.number } = {}) => {
    const paymentId = `${gateway}-${ref}`
    await db.query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, currency) VALUES ($1, $2, $2, $3, $4, 'completed', 'EUR')`,
      [order.id, gateway, paymentId, amount]
    )
    expect(await settlement.recordCapturedPayment({ tenantId, orderRef: ref, orderId: order.id, paymentId, grossInr: amount, currency: 'EUR', collectedOn: 'own', gateway: row })).toBe('own')
    return paymentId
  }
  /** "Refunded another way" on the order page: what is still owed, sent back from the store's bank. */
  const refundByHand = async (orderId: string) => {
    const req = await apiRequest('POST', 'http://localhost/api/test', { sid: staff.sid, body: { external: { method: 'bank_transfer', reference: `BANK-${sfx}` }, notify: false } })
    const url = new URL(process.env.DATABASE_URL!)
    const store = {
      tenantId, slug, displayName: 'Brezel Haus', plan: null,
      infra: { rdsEndpoint: url.hostname, rdsDb: url.pathname.slice(1), rdsPort: Number(url.port || 5432), dbSecretRef: null, iamAuth: false, s3Bucket: null, region: 'us-east-1' },
    }
    const res = await runWithTenantContext(store, () => refundRoute(req, { params: Promise.resolve({ id: orderId }) }))
    return { status: res.status, back: (await res.json()).totalRefunded }
  }
  const ownerRow = (ref: string, tenant = tenantId) =>
    db.queryOne(`SELECT status, gross_amount::float8 AS gross, refunded_amount::float8 AS refunded FROM tenant_transactions WHERE tenant_id = $1 AND order_ref = $2`, [tenant, ref])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    refunds = await import('@/lib/payments/refund')
    settlement = await import('@/lib/payments/route-settlement')
    ;({ runWithTenantContext } = await import('@/lib/tenancy/tenant-context'))
    refundRoute = (await import('@storefront/app/api/(public)/orders/[id]/refund/route')).POST
    staff = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['orders:write'])
    await db.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, country)
       VALUES ($1, $2, 'Brezel Haus', 'active', '{store}'::text[], 'DE'), ($3, $2 || '-other', 'Tee Kontor', 'active', '{store}'::text[], 'DE')`,
      [tenantId, slug, otherId]
    )
  })

  afterAll(async () => {
    for (const table of ['settlement_ledger', 'tenant_transactions']) await db.query(`DELETE FROM ${table} WHERE tenant_id = ANY($1::uuid[])`, [[tenantId, otherId]])
    await db.query(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [[tenantId, otherId]])
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [ids])
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [ids])
    await db.query(`DELETE FROM auth_sessions WHERE id = $1`, [staff.id])
    await endPool()
  })

  it('a bank transfer is refunded in part, then in full', async () => {
    const order = await typeOrder('part', 100)
    await pay(order, 100, 'bank_transfer')
    // A change of the order gave 30 back, as its own refund route records it.
    await refunds.recordExternalRefund({
      orderId: order.id, amount: 30, full: false, refund: { method: 'bank_transfer', reference: null, note: null }, purpose: 'order_adjustment', orderRef: order.number, tenantId,
    })
    expect(await ownerRow(order.number)).toEqual({ status: 'partially_refunded', gross: 100, refunded: 30 })
    expect(await refundByHand(order.id)).toEqual({ status: 200, back: 70 })
    expect(await ownerRow(order.number)).toEqual({ status: 'refunded', gross: 100, refunded: 100 })
  }, 30_000)

  it('a later payment for a change of the order is refunded on its own row', async () => {
    const order = await typeOrder('two', 120)
    const later = `${order.number}#adj-1`
    await pay(order, 100, 'manual_method')
    await pay(order, 20, 'upi_manual', { ref: later })
    expect(await refundByHand(order.id)).toEqual({ status: 200, back: 120 })
    expect([await ownerRow(order.number), await ownerRow(later)]).toEqual([
      { status: 'refunded', gross: 100, refunded: 100 },
      { status: 'refunded', gross: 20, refunded: 20 },
    ])
  }, 30_000)

  it('one refund counts once, and only in the store it belongs to', async () => {
    const order = await typeOrder('once', 50)
    const paymentId = await pay(order, 50, 'bank_transfer')
    // A bank's reference is no id of ours: another store has a payment with the same one.
    await settlement.recordCapturedPayment({ tenantId: otherId, orderRef: order.number, orderId: order.id, paymentId, grossInr: 50, currency: 'EUR', collectedOn: 'own', gateway: 'bank_transfer' })
    const refund = { tenantId, paymentId, refundId: `ext_${sfx}`, amount: 10, orderRef: order.number }
    expect([await settlement.applyDirectRefund(refund), await settlement.applyDirectRefund(refund)]).toEqual([true, false])
    expect(await settlement.applyDirectRefund({ ...refund, refundId: `none_${sfx}`, tenantId: null })).toBe(false)
    expect(await ownerRow(order.number)).toEqual({ status: 'partially_refunded', gross: 50, refunded: 10 })
    expect(await ownerRow(order.number, otherId)).toEqual({ status: 'captured', gross: 50, refunded: 0 })
  })

  it('a card payment is left to its gateway, which tells of the refund itself', async () => {
    const order = await typeOrder('card', 80)
    const paymentId = await pay(order, 80, 'stripe', { row: 'stripe_own' })
    expect(await refundByHand(order.id)).toEqual({ status: 200, back: 80 })
    expect(await ownerRow(order.number)).toEqual({ status: 'captured', gross: 80, refunded: 0 })
    await settlement.applyRouteRefund({ tenantId, paymentId, refundId: `re_${sfx}`, refundPaise: 8000, orderRef: order.number })
    expect(await ownerRow(order.number)).toEqual({ status: 'refunded', gross: 80, refunded: 80 })
  }, 30_000)

  it('cash on delivery stays settled', async () => {
    const order = await typeOrder('cod', 40, 'cod_collected')
    await settlement.recordCodSettlement({ tenantId, tenantSlug: slug, orderRef: order.number, grossAmountInr: 40, actualDelhiveryChargeInr: 0, collectedOn: 'own', ownAccount: true })
    expect(await refundByHand(order.id)).toEqual({ status: 200, back: 40 })
    expect(await ownerRow(order.number)).toEqual({ status: 'settled', gross: 40, refunded: 0 })
  }, 30_000)
})
