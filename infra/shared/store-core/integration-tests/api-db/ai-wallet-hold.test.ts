// @vitest-environment node
//
// DB-backed (jeffi_test): an AI call holds its estimate on the store wallet before the provider runs, so concurrent
// calls can't overdraw it; settling trues the hold up once (retries change nothing) and a failed call is refunded.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('AI wallet hold (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let billing: typeof import('@/lib/ai/billing')
  let hold: typeof import('@/lib/ai/call-hold')
  let cp: any
  const tenantId = crypto.randomUUID()
  const slug = 'apitest-aihold-' + crypto.randomBytes(3).toString('hex')
  // The dearest text row while the test runs, so the 'auto' hold prices from it.
  const provider = 'apitest_' + crypto.randomBytes(4).toString('hex')
  const estimate = [{ type: 'token_1k_in' as const, qty: 1 }]
  let price = 0

  const balance = async () => Number((await cp.query(`SELECT balance FROM tenant_wallets WHERE tenant_id = $1`, [tenantId])).rows[0].balance)
  const ledger = async (ref: string) => (await cp.query(`SELECT amount FROM wallet_ledger WHERE tenant_id = $1 AND external_ref = $2`, [tenantId, ref])).rows
  const billed = <T>(fn: () => Promise<T>) => billing.runBilledTo(tenantId, fn)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    billing = await import('@/lib/ai/billing')
    hold = await import('@/lib/ai/call-hold')
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1,$2,'AI hold test','active','{ecom}'::text[])`, [tenantId, slug])
    await cp.query(`INSERT INTO ai_price_list (capability, provider, model, unit_type, cost_inr) VALUES ('text', $1, '*', 'token_1k_in', 100)`, [provider])
    billing.__resetAiBillingCache()
    price = await billing.aiChargeInr('text', 'auto', 'auto', estimate)
    expect(price).toBeGreaterThan(0)
    // Room for two holds, not three.
    await cp.query(`INSERT INTO tenant_wallets (tenant_id, balance, min_balance) VALUES ($1, $2, 0)`, [tenantId, price * 2.5])
  })

  afterAll(async () => {
    await db.query(`DELETE FROM ai_usage WHERE ref = $1`, [`tenant:${tenantId}`]).catch(() => {})
    await cp.query(`DELETE FROM wallet_ledger WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenant_wallets WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM ai_price_list WHERE provider = $1`, [provider]).catch(() => {})
    await endPool()
  })

  let held: string[] = []

  it('lets concurrent calls hold only what the wallet covers, never below the floor', async () => {
    const results = await billed(() => Promise.allSettled(Array.from({ length: 5 }, () => hold.holdCall('apitest_feature', 'text', estimate))))
    held = results.filter(r => r.status === 'fulfilled').map(r => (r as PromiseFulfilledResult<string>).value)
    const refused = results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason)
    expect(held).toHaveLength(2)
    expect(refused).toHaveLength(3)
    for (const e of refused) {
      expect(e).toBeInstanceOf(billing.AiWalletError)
      expect(e.status).toBe(402)
    }
    expect(await balance()).toBeCloseTo(price * 0.5, 2)
    const rows = await db.queryMany<{ status: string; error: string | null }>(`SELECT status, error FROM ai_usage WHERE ref = $1`, [`tenant:${tenantId}`])
    expect(rows.filter(r => r.status === 'pending')).toHaveLength(2)
    expect(rows.filter(r => r.status === 'failed' && r.error === 'insufficient_balance')).toHaveLength(3)
  })

  it('trues a hold up to the real price once, however often settle runs', async () => {
    const [first] = held
    const real = { units: [{ type: 'token_1k_in' as const, qty: 0.5 }] }
    await billed(() => hold.settleCall(first, real))
    await billed(() => hold.settleCall(first, real))
    expect(await ledger(`ai:${first}`)).toEqual([{ amount: expect.anything() }])
    expect(Number((await ledger(`ai:${first}`))[0].amount)).toBeCloseTo(-price / 2, 2)
    expect(await balance()).toBeCloseTo(price, 2)
  })

  it('refunds a call that delivered nothing, once', async () => {
    const [, second] = held
    await billed(() => hold.releaseCall(second, new Error('provider down')))
    await billed(() => hold.releaseCall(second, new Error('provider down')))
    expect(Number((await ledger(`ai:${second}`))[0].amount)).toBe(0)
    expect(await balance()).toBeCloseTo(price * 2, 2)
    const row = await db.queryOne<{ status: string; price_inr: string }>(`SELECT status, price_inr FROM ai_usage WHERE id = $1`, [second])
    expect(row).toMatchObject({ status: 'failed' })
    expect(Number(row!.price_inr)).toBe(0)
  })
})
