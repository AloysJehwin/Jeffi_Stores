// @vitest-environment node
//
// DB-backed (jeffi_test): a coupon's wallet credit reaches the store's wallet when its build starts
// (lib/provisioning/start-store.ts), and the daily sweep doesn't give it again. Provisioning and emails are stubbed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@controller/lib/provisioning/trigger', () => ({ triggerProvisioning: vi.fn().mockResolvedValue({ ok: true }), resolveRestoreKey: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/shared/ecom-emails', async orig => {
  const mod = (await orig()) as Record<string, unknown>
  return Object.fromEntries(Object.entries(mod).map(([k, v]) => [k, typeof v === 'function' ? vi.fn().mockResolvedValue(undefined) : v]))
})

describe.skipIf(!API_DB_ENABLED)('coupon wallet credit (real DB)', () => {
  let cp: any
  const tag = crypto.randomBytes(3).toString('hex')
  const tenantId = crypto.randomUUID()
  let ownerId = ''

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    ownerId = (await cp.query(`INSERT INTO owners (email) VALUES ($1) RETURNING id`, [`cpn-wallet-${tag}@jeffi.test`])).rows[0].id
    await cp.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Wallet Store', 'awaiting_payment', '{ecom}'::text[])`,
      [tenantId, `cpn-wallet-${tag}`]
    )
    await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [ownerId, tenantId])
    const c = (await cp.query(`INSERT INTO platform_coupons (code, name, benefits) VALUES ($1, 'Test', $2::jsonb) RETURNING id`, [`WALLET-${tag.toUpperCase()}`, JSON.stringify([{ kind: 'wallet_credit', amountInr: 500 }])])).rows[0]
    await cp.query(`INSERT INTO platform_coupon_claims (coupon_id, owner_id, source) VALUES ($1, $2, 'plan')`, [c.id, ownerId])
  })

  afterAll(async () => {
    for (const [sql, p] of [
      [`DELETE FROM platform_coupon_uses WHERE claim_id IN (SELECT id FROM platform_coupon_claims WHERE owner_id = $1)`, ownerId],
      [`DELETE FROM platform_coupon_claims WHERE owner_id = $1`, ownerId],
      [`DELETE FROM platform_coupons WHERE code = $1`, `WALLET-${tag.toUpperCase()}`],
      [`DELETE FROM wallet_ledger WHERE tenant_id = $1`, tenantId],
      [`DELETE FROM tenant_wallets WHERE tenant_id = $1`, tenantId],
      [`DELETE FROM owner_tenants WHERE tenant_id = $1`, tenantId],
      [`DELETE FROM tenants WHERE id = $1`, tenantId],
      [`DELETE FROM owners WHERE id = $1`, ownerId],
    ] as const)
      await cp.query(sql, [p]).catch(() => {})
    await endPool()
  })

  const ledger = async () => (await cp.query(`SELECT amount, external_ref FROM wallet_ledger WHERE tenant_id = $1`, [tenantId])).rows

  it('arrives when the build starts, once', async () => {
    const { startStore } = await import('@controller/lib/provisioning/start-store')
    await startStore({ id: tenantId })
    for (let i = 0; i < 50 && !(await ledger()).length; i++) await new Promise(r => setTimeout(r, 100))
    expect((await ledger()).map((r: any) => [Number(r.amount), r.external_ref])).toEqual([[500, expect.stringMatching(/^coupon:/)]])
    // The store runs; the daily sweep has nothing more to give.
    await cp.query(`UPDATE tenants SET status = 'active' WHERE id = $1`, [tenantId])
    const { sweepWalletCoupons } = await import('@controller/lib/platform-coupons/claims')
    await sweepWalletCoupons()
    await sweepWalletCoupons()
    expect(await ledger()).toHaveLength(1)
    const uses = (await cp.query(`SELECT u.state FROM platform_coupon_uses u JOIN platform_coupon_claims c ON c.id = u.claim_id WHERE c.owner_id = $1`, [ownerId])).rows
    expect(uses).toEqual([{ state: 'used' }])
  })
})
