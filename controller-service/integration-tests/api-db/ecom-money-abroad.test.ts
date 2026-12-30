// @vitest-environment node
//
// DB-backed tests (jeffi_test): a store paying the platform in its own currency. The version a checkout noted is fixed
// by its first payment and the wallet shown at its rate; a first checkout nobody paid is no subscription; a country
// change waits while billing holds it, else clears the wallet's currency, rate and version; a draft is confirmed only
// as it was read. Made-up rows (a country code no country has, random ids and names), all deleted afterwards.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { defaultsForCountry } from '@jeffi/i18n'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('money abroad (real DB)', () => {
  let cp: any
  let versions: typeof import('@/lib/billing/price-version')
  let prices: typeof import('@controller/lib/region/country-prices')
  let region: typeof import('@controller/lib/region/set-store-region')
  const tenantId = crypto.randomUUID()
  const slug = 'apitest-abroad-' + crypto.randomBytes(3).toString('hex')
  const actor = { id: null, email: `apitest-${crypto.randomBytes(3).toString('hex')}@jeffi.test` }
  const COUNTRY = 'QZ'
  const sets: string[] = []
  let draftId = ''

  const addSet = async (rate: number, confirmed: boolean) => {
    const { rows } = await cp.query(
      `INSERT INTO country_price_sets (country, currency, fx_per_inr, fx_as_of, factor, created_by, confirmed_by, confirmed_at)
       VALUES ($1, 'EUR', $2, '2026-12-28', 1.1, $3, $4, CASE WHEN $5 THEN now() END) RETURNING id::text AS id`,
      [COUNTRY, rate, actor.email, confirmed ? actor.email : null, confirmed]
    )
    sets.push(rows[0].id)
    return rows[0].id as string
  }
  const seenAt = async (id: string) => ((await cp.query(`SELECT updated_at FROM country_price_sets WHERE id = $1`, [id])).rows[0].updated_at as Date).toISOString()

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    versions = await import('@/lib/billing/price-version')
    prices = await import('@controller/lib/region/country-prices')
    region = await import('@controller/lib/region/set-store-region')
    const de = defaultsForCountry('DE')
    await cp.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, country, currency, time_zone, tax_regime, fy_start_month)
       VALUES ($1, $2, 'API Test Abroad', 'active', '{showcase}'::text[], 'DE', $3, $4, $5, $6)`,
      [tenantId, slug, de.currency, de.timeZone, de.taxRegime, de.fyStartMonth]
    )
  })

  afterAll(async () => {
    await cp.query(`DELETE FROM controller_audit_log WHERE actor_email = $1`, [actor.email]).catch(() => {})
    await cp.query(`DELETE FROM billing_subscriptions WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenant_price_sets WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM wallet_ledger WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM tenant_wallets WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    await cp.query(`DELETE FROM country_price_sets WHERE id = ANY($1::uuid[])`, [sets]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {})
    await endPool()
  })

  it('fixes the version a checkout noted when its first payment arrives and shows the wallet at its rate; a later payment keeps it', async () => {
    const first = await addSet(0.01, true)
    const later = await addSet(0.012, true)
    draftId = await addSet(0.011, false)
    expect(await versions.holdPriceVersion(tenantId, draftId)).toBeNull()
    expect(await versions.holdPriceVersion(tenantId, first)).toBe(first)
    expect(await versions.holdPriceVersion(tenantId, later)).toBe(first)
    const w = (await cp.query(`SELECT shown_currency, per_inr::float8 AS per_inr, price_set_id::text AS set_id FROM tenant_wallets WHERE tenant_id = $1`, [tenantId])).rows[0]
    expect(w).toMatchObject({ shown_currency: 'EUR', set_id: first })
    expect(w.per_inr).toBeCloseTo(0.011, 8)
  })

  it('confirms a draft only as it was read, to the millisecond the page got', async () => {
    // Saved at a time with microseconds: the page reads it to the millisecond.
    await cp.query(`UPDATE country_price_sets SET updated_at = '2026-12-29 08:00:00.123456+00' WHERE id = $1`, [draftId])
    const seen = await seenAt(draftId)
    expect(seen).toBe('2026-12-29T08:00:00.123Z')
    expect(await prices.confirmDraft(draftId, { confirm: COUNTRY, updatedAt: '2026-12-29T08:00:00.122Z' }, actor)).toEqual({ ok: false, error: 'changed' })
    // Saved again meanwhile.
    await cp.query(`UPDATE country_price_sets SET updated_at = '2026-12-29 08:05:00.000001+00' WHERE id = $1`, [draftId])
    expect(await prices.confirmDraft(draftId, { confirm: COUNTRY, updatedAt: seen }, actor)).toEqual({ ok: false, error: 'changed' })
    const fresh = await seenAt(draftId)
    const done = await prices.confirmDraft(draftId, { confirm: COUNTRY.toLowerCase(), updatedAt: fresh }, actor)
    expect(done).toMatchObject({ ok: true, set: { id: draftId, country: COUNTRY, confirmedBy: actor.email } })
    expect(await prices.confirmDraft(draftId, { confirm: COUNTRY, updatedAt: fresh }, actor)).toEqual({ ok: false, error: 'notDraft' })
  })

  it("doesn't count a first checkout nobody paid; a running subscription or money in the wallet's own currency holds the country", async () => {
    const rzp = `sub_dbt_${crypto.randomBytes(4).toString('hex')}`
    await cp.query(
      `INSERT INTO billing_subscriptions (tenant_id, razorpay_subscription_id, status, is_current, amount_paise, lines, currency) VALUES ($1, $2, 'created', true, 4299, '[]'::jsonb, 'EUR')`,
      [tenantId, rzp]
    )
    expect(await prices.subscribedCurrency(tenantId)).toBeNull()
    expect(await region.billingHold(tenantId)).toBeNull()
    await cp.query(`UPDATE billing_subscriptions SET status = 'active' WHERE razorpay_subscription_id = $1`, [rzp])
    expect((await prices.subscribedCurrency(tenantId))?.trim()).toBe('EUR')
    expect(await region.setStoreRegion(tenantId, { country: 'FR' }, actor)).toEqual({ ok: false, status: 409, code: 'billing', reason: 'subscription' })
    await cp.query(`UPDATE billing_subscriptions SET status = 'cancelled', is_current = false WHERE razorpay_subscription_id = $1`, [rzp])
    await cp.query(`UPDATE tenant_wallets SET balance = 5 WHERE tenant_id = $1`, [tenantId])
    expect(await region.billingHold(tenantId)).toBe('wallet')
    expect(await region.setStoreRegion(tenantId, { country: 'FR' }, actor)).toEqual({ ok: false, status: 409, code: 'billing', reason: 'wallet' })
    expect((await cp.query(`SELECT country FROM tenants WHERE id = $1`, [tenantId])).rows[0].country).toBe('DE')
    await cp.query(`UPDATE tenant_wallets SET balance = 0 WHERE tenant_id = $1`, [tenantId])
    expect(await region.billingHold(tenantId)).toBeNull()
  })

  it("starts a new country afresh: the wallet's currency, its rate and the fixed version go with the old country", async () => {
    expect(await region.setStoreRegion(tenantId, { country: 'FR' }, actor)).toMatchObject({ ok: true, region: { country: 'FR' } })
    expect((await cp.query(`SELECT shown_currency, per_inr, price_set_id FROM tenant_wallets WHERE tenant_id = $1`, [tenantId])).rows[0]).toEqual({
      shown_currency: null, per_inr: null, price_set_id: null,
    })
    expect((await cp.query(`SELECT 1 FROM tenant_price_sets WHERE tenant_id = $1`, [tenantId])).rows).toHaveLength(0)
    expect((await cp.query(`SELECT country FROM tenants WHERE id = $1`, [tenantId])).rows[0].country).toBe('FR')
  })
})
