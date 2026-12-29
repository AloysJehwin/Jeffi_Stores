import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({
  billed: ['INR'] as string[],
  on: false,
  country: 'US',
  rows: {} as Record<string, Row[]>,
  sql: [] as { sql: string; params: unknown[] }[],
}))

vi.mock('server-only', () => ({}))
vi.mock('@jeffi/pricing', async importOriginal => ({ ...(await importOriginal<typeof import('@jeffi/pricing')>()), BILLED_CURRENCIES: state.billed }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({
    query: async (sql: string, params: unknown[] = []) => {
      state.sql.push({ sql, params })
      const key = Object.keys(state.rows).find(k => sql.includes(k))
      return { rows: key ? state.rows[key] : [] }
    },
  }),
}))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/wallet', () => ({ setWalletRate: vi.fn(async () => ({ ok: true, moved: -36.08 })) }))
vi.mock('@controller/lib/region/intl-billing', () => ({ intlBillingEnabled: vi.fn(async () => state.on) }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: vi.fn(async () => ({ country: state.country, isIndia: state.country === 'IN' })) }))

import { PROPOSAL_RATES_AS_OF, PROPOSED_SETS, localMonthly, localUnit } from '@jeffi/pricing'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { setWalletRate } from '@/lib/payments/wallet'
import { intlBillingEnabled } from '@controller/lib/region/intl-billing'
import {
  RUPEES, confirmDraft, countryMoney, discardDraft, draftProposal, fixTenantPrices, moveTenantPrices, saveDraft, storeTerms,
} from '@controller/lib/region/country-prices'

const row = (over: Row = {}): Row => ({
  id: 'set-us-1', country: 'US', currency: 'USD', rate: 0.0107, rate_as_of: '2026-12-28', fx_source: 'ECB', factor: 1, rounding: 'whole',
  plan_prices: {}, note: null, created_by: 'staff@example.com', created_at: new Date('2026-12-29T08:00:00Z'), updated_at: new Date('2026-12-29T08:00:00Z'),
  confirmed_by: 'founder@example.com', confirmed_at: new Date('2026-12-29T09:00:00Z'), ...over,
})
const actor = { id: 'm1', email: 'staff@example.com' }
const asked = (part: string) => state.sql.filter(s => s.sql.includes(part))

beforeEach(() => {
  state.billed.splice(0, state.billed.length, 'INR')
  state.on = false
  state.country = 'US'
  state.rows = {}
  state.sql = []
  vi.mocked(controllerAudit).mockClear()
  vi.mocked(intlBillingEnabled).mockClear()
})

describe('countryMoney', () => {
  it('keeps India in rupees without asking anything', async () => {
    state.billed.push('USD')
    state.on = true
    expect(await countryMoney('in')).toBe(RUPEES)
    expect(state.sql).toEqual([])
    expect(intlBillingEnabled).not.toHaveBeenCalled()
  })

  it('stays in rupees abroad while the switch is off, or while billing charges rupees only', async () => {
    state.rows = { 'FROM country_price_sets WHERE country': [row()] }
    state.billed.push('USD')
    expect(await countryMoney('US')).toBe(RUPEES)
    expect(intlBillingEnabled).toHaveBeenCalledTimes(1)
    expect(state.sql).toEqual([])
    state.billed.splice(1)
    state.on = true
    expect(await countryMoney('US')).toBe(RUPEES)
    expect(asked('FROM country_price_sets')).toEqual([])
  })

  it('reads the currencies the console ticked before the code’s', async () => {
    state.on = true
    state.rows = { 'FROM platform_infra': [{ value: '["USD","XYZ","usd"]' }], 'FROM country_price_sets WHERE country': [row()] }
    expect((await countryMoney('US')).currency).toBe('USD')
    state.rows['FROM platform_infra'] = [{ value: '["INR"]' }]
    state.billed.push('USD')
    expect(await countryMoney('US')).toBe(RUPEES)
  })

  it('keeps a store that pays in rupees in rupees after its currency is ticked', async () => {
    state.billed.push('USD')
    state.on = true
    state.rows = { 'FROM billing_subscriptions': [{ currency: 'INR' }], 'FROM country_price_sets WHERE country': [row()] }
    expect(await countryMoney('US', { tenantId: 't1' })).toBe(RUPEES)
    expect(asked('FROM billing_subscriptions')[0].params).toEqual(['t1', ['cancelled', 'completed', 'expired', 'superseded', 'abandoned']])
  })

  it("converts with the country's confirmed prices once all is on, own plan and item prices first", async () => {
    state.billed.push('USD')
    state.on = true
    state.rows = { 'FROM country_price_sets WHERE country': [row({ factor: 1.1, plan_prices: { grow: { small: 39 } }, item_prices: { showcase_site: 3 } })] }
    const money = await countryMoney('us')
    const set = { country: 'US', currency: 'USD', rate: 0.0107, rateAsOf: '2026-12-28', factor: 1.1, rounding: 'whole' as const, planPrices: {} }
    expect(money.currency).toBe('USD')
    expect(money.fx?.asOf).toBe('2026-12-28')
    expect(money.fx?.perInr).toBeCloseTo(0.01177, 6)
    expect(money.month(3076.95)).toBe(localMonthly(set, 3076.95))
    expect(money.month(3076.95, { slug: 'grow', size: 'small' })).toBe(39)
    expect(money.month(3076.95, { slug: 'grow', size: 'medium' })).toBe(localMonthly(set, 3076.95))
    expect(money.unit(1.2)).toBe(localUnit(set, 1.2))
    expect([money.own('showcase_site'), money.own('showcase_picture'), RUPEES.own('showcase_site')]).toEqual([3, null, null])
    expect(money.normal(16.2)).toBe(17)
    expect(asked('confirmed_at IS NOT NULL')[0].params).toEqual(['US'])
  })

  it('stays in rupees when the prices are in a currency billing cannot charge, or there are none', async () => {
    state.billed.push('USD')
    state.on = true
    state.rows = { 'FROM country_price_sets WHERE country': [row({ country: 'AU', currency: 'AUD' })] }
    expect(await countryMoney('AU')).toBe(RUPEES)
    state.rows = {}
    expect(await countryMoney('GB')).toBe(RUPEES)
  })

  it("prices a store at the version fixed for it, and ignores a version of another country", async () => {
    state.billed.push('USD')
    state.on = true
    state.rows = {
      'FROM tenant_price_sets t JOIN': [row({ id: 'set-us-old', rate: 0.012 })],
      'FROM country_price_sets WHERE country': [row()],
    }
    expect((await countryMoney('US', { tenantId: 't1' })).fx?.perInr).toBeCloseTo(0.012, 6)
    expect(asked('FROM tenant_price_sets t JOIN')[0].params).toEqual(['t1'])
    state.rows['FROM country_price_sets WHERE country'] = []
    expect((await countryMoney('GB', { tenantId: 't1' })).currency).toBe('INR')
  })
})

describe('storeTerms: the three states', () => {
  it('India pays in rupees; abroad with the switch off is asked, as today', async () => {
    state.country = 'IN'
    expect(await storeTerms('t1')).toMatchObject({ pay: 'india', currency: 'INR' })
    state.country = 'US'
    expect(await storeTerms('t1')).toMatchObject({ pay: 'ask', currency: 'INR', set: null })
    expect(state.sql).toEqual([])
  })

  it('switch on: a card in rupees until the prices are confirmed and the currency ticked, then the own currency', async () => {
    state.on = true
    expect(await storeTerms('t1')).toMatchObject({ pay: 'card', currency: 'INR', set: null })
    state.rows = { 'FROM country_price_sets WHERE country': [row()] }
    expect(await storeTerms('t1')).toMatchObject({ pay: 'card', currency: 'INR', set: null })
    state.billed.push('USD')
    const t = await storeTerms('t1')
    expect(t).toMatchObject({ pay: 'card', currency: 'USD', chargeable: true, set: { id: 'set-us-1', currency: 'USD' } })
    expect(t.perInr).toBeCloseTo(0.0107, 6)
  })

  it('a store subscribed in its currency keeps it, charging nothing new, after the currency is unticked', async () => {
    state.on = true
    state.rows = { 'FROM tenant_price_sets t JOIN': [row()], 'FROM billing_subscriptions': [{ currency: 'USD' }] }
    expect(await storeTerms('t1')).toMatchObject({ currency: 'USD', chargeable: false })
  })

  it('does not count a first checkout nobody paid as a subscription', async () => {
    state.on = true
    await storeTerms('t1')
    expect(asked('FROM billing_subscriptions')[0].sql).toContain("AND is_current AND status <> ALL($2::text[]) AND NOT (status = 'created' AND replaces_id IS NULL)")
  })
})

describe('drafts and the confirmation', () => {
  it('saves one draft per country, abroad only, and refuses unsound prices', async () => {
    const draft = { country: 'us', currency: ' usd ', rate: 0.0107, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole' as const, note: ' first ' }
    state.rows = { 'INSERT INTO country_price_sets': [row({ confirmed_at: null, confirmed_by: null })] }
    expect(await saveDraft({ ...draft, country: 'IN' }, actor)).toEqual({ ok: false, error: 'country' })
    expect(await saveDraft({ ...draft, country: 'JP' }, actor)).toEqual({ ok: false, error: 'country' })
    expect(await saveDraft({ ...draft, factor: 9 }, actor)).toEqual({ ok: false, error: 'factor' })
    expect(await saveDraft({ ...draft, itemPrices: { sms: 1 } }, actor)).toEqual({ ok: false, error: 'itemPrice' })
    expect(state.sql).toEqual([])
    const r = await saveDraft(draft, actor)
    expect(r).toMatchObject({ ok: true, set: { id: 'set-us-1', confirmedAt: null } })
    const insert = asked('INSERT INTO country_price_sets')[0]
    expect(insert.sql).toContain('ON CONFLICT (country) WHERE confirmed_at IS NULL')
    expect(insert.params).toEqual(['US', 'USD', 0.0107, '2026-12-28', null, 1, 'whole', '{}', '{}', 'first', 'staff@example.com'])
  })

  it('fills drafts from the proposal for the countries that have nothing yet', async () => {
    state.rows = { 'SELECT DISTINCT country': [{ country: 'US' }, { country: 'DE' }], 'INSERT INTO country_price_sets': [row({ confirmed_at: null })] }
    expect(await draftProposal(actor)).toBe(PROPOSED_SETS.length - 2)
    const inserts = asked('INSERT INTO country_price_sets')
    expect(inserts.map(i => i.params[0])).not.toContain('US')
    expect(inserts.every(i => i.params[3] === PROPOSAL_RATES_AS_OF)).toBe(true)
    for (const i of inserts) expect(JSON.parse(String(i.params[8]))).toEqual(PROPOSED_SETS.find(p => p.country === i.params[0])!.itemPrices)
  })

  it('confirms a draft only with its country typed again, once, and records who did', async () => {
    const seen = (confirm: string) => ({ confirm, updatedAt: '2026-12-29T08:00:00.000Z' })
    state.rows = { 'WHERE id = $1': [] }
    expect(await confirmDraft('x', seen('US'), actor)).toEqual({ ok: false, error: 'notFound' })
    state.rows = { 'SELECT id::text AS id': [row()] }
    expect(await confirmDraft('set-us-1', seen('US'), actor)).toEqual({ ok: false, error: 'notDraft' })
    state.rows = { 'SELECT id::text AS id': [row({ confirmed_at: null, confirmed_by: null })] }
    expect(await confirmDraft('set-us-1', seen('GB'), actor)).toEqual({ ok: false, error: 'confirmMismatch' })
    expect(asked('UPDATE country_price_sets')).toEqual([])
    state.rows = { 'UPDATE country_price_sets': [row()], 'SELECT id::text AS id': [row({ confirmed_at: null, confirmed_by: null })] }
    const r = await confirmDraft('set-us-1', seen(' us '), actor)
    expect(r).toMatchObject({ ok: true, set: { country: 'US', confirmedBy: 'founder@example.com' } })
    const update = asked('UPDATE country_price_sets')[0]
    expect(update.params).toEqual(['set-us-1', 'staff@example.com', '2026-12-29T08:00:00.000Z'])
    expect(update.sql).toContain("date_trunc('milliseconds', updated_at) = $3::timestamptz")
    expect(controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'confirm', entityType: 'country_price_set', entityId: 'set-us-1' }))
  })

  it('confirms only the draft the founder saw: one saved since is refused as changed', async () => {
    const draft = row({ confirmed_at: null, confirmed_by: null, updated_at: new Date('2026-12-29T08:30:00.250Z') })
    state.rows = { 'SELECT id::text AS id': [draft] }
    expect(await confirmDraft('set-us-1', { confirm: 'US', updatedAt: '2026-12-29T08:00:00.000Z' }, actor)).toEqual({ ok: false, error: 'changed' })
    expect(asked('UPDATE country_price_sets')).toEqual([])
    // Saved between the read and the confirmation: the update matches no row.
    expect(await confirmDraft('set-us-1', { confirm: 'US', updatedAt: '2026-12-29T08:30:00.250Z' }, actor)).toEqual({ ok: false, error: 'changed' })
    expect(controllerAudit).not.toHaveBeenCalled()
  })

  it('saves over the open draft only while it is the one the editor started from', async () => {
    const draft = { country: 'US', currency: 'USD', rate: 0.0107, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole' as const, note: null }
    state.rows = { 'UPDATE country_price_sets': [row({ confirmed_at: null, confirmed_by: null })] }
    expect(await saveDraft({ ...draft, updatedAt: '2026-12-29T08:00:00.000Z' }, actor)).toMatchObject({ ok: true, set: { id: 'set-us-1' } })
    const update = asked('UPDATE country_price_sets')[0]
    expect(update.sql).toContain("WHERE country = $1 AND confirmed_at IS NULL AND date_trunc('milliseconds', updated_at) = $11::timestamptz")
    expect(update.params.at(-1)).toBe('2026-12-29T08:00:00.000Z')
    expect(asked('INSERT INTO country_price_sets')).toEqual([])
    state.rows = {}
    expect(await saveDraft({ ...draft, updatedAt: '2026-12-29T08:00:00.000Z' }, actor)).toEqual({ ok: false, error: 'changed' })
    // A new draft while somebody else's is open.
    expect(await saveDraft({ ...draft, updatedAt: null }, actor)).toEqual({ ok: false, error: 'changed' })
    expect(asked('INSERT INTO country_price_sets')[0].sql).toContain('ON CONFLICT (country) WHERE confirmed_at IS NULL DO NOTHING')
  })

  it("refuses a rate more than a quarter off the last confirmed one, or the proposal's, saying when it stands the wrong way round", async () => {
    const draft = { country: 'US', currency: 'USD', rate: 93.5, rateAsOf: '2026-12-28', factor: 1, rounding: 'whole' as const, note: null, updatedAt: null }
    state.rows = { 'AND confirmed_at IS NOT NULL ORDER BY': [row({ rate: 0.0107 })] }
    expect(await saveDraft(draft, actor)).toEqual({ ok: false, error: 'rateInverted' })
    expect(await saveDraft({ ...draft, rate: 0.02 }, actor)).toEqual({ ok: false, error: 'rateOff' })
    expect(asked('INSERT INTO country_price_sets')).toEqual([])
    // Nothing confirmed yet: the proposal's rate.
    state.rows = {}
    expect(await saveDraft({ ...draft, country: 'GB', currency: 'GBP', rate: 119.5 }, actor)).toEqual({ ok: false, error: 'rateInverted' })
    // A confirmation checks the draft's rate the same way.
    state.rows = { 'WHERE id = $1': [row({ rate: 93.5, confirmed_at: null, confirmed_by: null })], 'AND confirmed_at IS NOT NULL ORDER BY': [row({ rate: 0.0107 })] }
    expect(await confirmDraft('set-us-1', { confirm: 'US', updatedAt: '2026-12-29T08:00:00.000Z' }, actor)).toEqual({ ok: false, error: 'rateInverted' })
    expect(asked('UPDATE country_price_sets')).toEqual([])
  })

  it('throws away a draft, never a confirmed version', async () => {
    expect(await discardDraft('set-us-1', actor)).toBe(false)
    expect(controllerAudit).not.toHaveBeenCalled()
    state.rows = { 'DELETE FROM country_price_sets': [{ country: 'US' }] }
    expect(await discardDraft('set-us-2', actor)).toBe(true)
    expect(asked('DELETE FROM country_price_sets')[0].sql).toContain('confirmed_at IS NULL')
    expect(controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'discard', entityId: 'set-us-2' }))
  })
})

describe("a store's version", () => {
  it('is fixed at subscription to the version in force, and kept after', async () => {
    state.rows = { 'SELECT set_id::text AS id': [{ id: 'set-us-1' }] }
    expect(await fixTenantPrices('t1', 'US')).toBe('set-us-1')
    const insert = asked('INSERT INTO tenant_price_sets')[0]
    expect(insert.sql).toContain('ON CONFLICT (tenant_id) DO NOTHING')
    expect(insert.params).toEqual(['t1', 'US', null, null])
    await fixTenantPrices('t1', 'US', null, 'set-us-1')
    expect(asked('INSERT INTO tenant_price_sets')[1].params).toEqual(['t1', 'US', null, 'set-us-1'])
  })

  it('moves only to a confirmed version of its own country, by our decision', async () => {
    expect(await moveTenantPrices('t1', 'set-gb-1', 'US', actor)).toBe(false)
    expect(controllerAudit).not.toHaveBeenCalled()
    state.rows = { 'INSERT INTO tenant_price_sets': [{ set_id: 'set-us-2' }] }
    expect(await moveTenantPrices('t1', 'set-us-2', 'US', actor)).toBe(true)
    expect(asked('INSERT INTO tenant_price_sets')[1].sql).toContain('confirmed_at IS NOT NULL')
    expect(controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'move_prices', entityType: 'tenant', entityId: 't1' }))
    expect(setWalletRate).not.toHaveBeenCalled()
  })

  it("keeps a wallet's balance in its currency when the store moves", async () => {
    state.rows = {
      'INSERT INTO tenant_price_sets': [{ set_id: 'set-us-2' }],
      'JOIN country_price_sets': [row({ id: 'set-us-2', rate: 0.0126, factor: 1.1, rate_as_of: '2027-02-01' })],
    }
    expect(await moveTenantPrices('t1', 'set-us-2', 'US', actor)).toBe(true)
    expect(setWalletRate).toHaveBeenCalledWith('t1', { currency: 'USD', perInr: 0.0126 * 1.1, setId: 'set-us-2' }, { note: 'Prices of 2027-02-01: balance kept in USD' })
  })
})
