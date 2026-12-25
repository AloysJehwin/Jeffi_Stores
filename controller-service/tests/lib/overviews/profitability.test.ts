import { describe, it, expect, vi } from 'vitest'
import type { Pool } from 'pg'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import {
  BILL_GAPS,
  DEFAULT_MESSAGING,
  SELF_HOSTED,
  billerLabel,
  flowSeries,
  loadIncome,
  loadSpend,
  loadStoreOptions,
  loadStoreProfit,
  netProfit,
  providerLabel,
} from '@controller/lib/overviews/profitability'
import type { StoreAiResult } from '@controller/lib/overviews/profitability-store-ai'
import { PLATFORM_TENANT_ID } from '@controller/lib/overviews/ecom-platform'

const period = { from: '2026-11-01', to: '2026-11-30' }
const prevPeriod = ['2026-10-02', '2026-10-31']
const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'
const T3 = '33333333-3333-4333-8333-333333333333'
const T4 = '44444444-4444-4444-8444-444444444444'
const T5 = '55555555-5555-4555-8555-555555555555'

type Rows = Record<string, unknown>[]

/** A pool whose query answers by the first matching SQL fragment; records every call. */
function fakePool(routes: [RegExp, Rows | ((params: unknown[]) => Rows)][]) {
  const calls: { sql: string; params: unknown[] }[] = []
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params })
    const hit = routes.find(([re]) => re.test(sql))
    const rows = hit ? (typeof hit[1] === 'function' ? hit[1](params) : hit[1]) : []
    return { rows }
  })
  return { pool: { query } as unknown as Pool, calls }
}

describe('loadIncome', () => {
  const routes = (): [RegExp, Rows | ((params: unknown[]) => Rows)][] => [
    [/SUM\(r\.amount\) AS v/, params => (params[0] === period.from ? [{ bucket: '2026-11-01', v: '1050' }] : [{ bucket: '2026-10-02', v: '420' }])],
    [/r\.stream,/, [{ stream: 'store_plan', cur: 1000, prev: 400 }, { stream: 'messaging', cur: 50, prev: 20 }]],
    [/AS topup_count/, [{ topups: '500', topups_prev: '200', topup_count: 2, balance: '321.456' }]],
  ]

  it('builds streams, groups, the aligned series and the top-up flow', async () => {
    const { pool } = fakePool(routes())
    const r = await loadIncome(pool, period)
    expect(r.range).toEqual(period)
    expect(r.previous_range).toEqual({ from: prevPeriod[0], to: prevPeriod[1] })
    expect(r.bucket).toBe('day')
    expect(r.streams.map(s => [s.stream, s.cur, s.prev])).toEqual([
      ['store_plan', 1000, 400],
      ['messaging', 50, 20],
    ])
    expect(r.total).toEqual({ cur: 1050, prev: 420, delta: 1.5 })
    expect(r.groups.subscriptions).toMatchObject({ cur: 1000, prev: 400 })
    expect(r.groups.usage).toMatchObject({ cur: 50, prev: 20 })
    expect(r.series).toEqual([{ bucket: '2026-11-01', current: 1050, previous: 420 }])
    expect(r.topups).toEqual({ cur: 500, prev: 200, delta: 1.5 })
    expect(r.topup_count).toBe(2)
    expect(r.wallet_balance).toBe(321.46)
  })

  it('has no tenant parameter or filter for the whole platform', async () => {
    const { pool, calls } = fakePool(routes())
    await loadIncome(pool, period)
    expect(calls).toHaveLength(4)
    for (const c of calls) expect(c.sql).not.toMatch(/= \$\d+::uuid/)
    const by = calls.find(c => /r\.stream,/.test(c.sql))!
    expect(by.params).toEqual([period.from, period.to, ...prevPeriod])
    expect(calls.filter(c => /SUM\(r\.amount\) AS v/.test(c.sql)).map(c => c.params)).toEqual([
      [period.from, period.to],
      [prevPeriod[0], prevPeriod[1]],
    ])
  })

  it('scopes every query to one store with the tenant id as the last parameter', async () => {
    const { pool, calls } = fakePool(routes())
    await loadIncome(pool, period, T1)
    expect(calls).toHaveLength(4)
    for (const c of calls) expect(c.params[c.params.length - 1]).toBe(T1)
    const by = calls.find(c => /r\.stream,/.test(c.sql))!
    expect(by.sql).toContain('r.tenant_id = $5::uuid')
    expect(by.params).toEqual([period.from, period.to, ...prevPeriod, T1])
    for (const c of calls.filter(c => /SUM\(r\.amount\) AS v/.test(c.sql))) {
      expect(c.sql).toContain('r.tenant_id = $3::uuid')
      expect(c.params).toHaveLength(3)
    }
    const w = calls.find(c => /AS topup_count/.test(c.sql))!
    expect(w.sql).toContain('tw.tenant_id = $5::uuid')
    expect(w.sql).toContain('wl.tenant_id = $5::uuid')
  })

  it('reads zeros from an empty wallet row', async () => {
    const { pool } = fakePool([])
    const r = await loadIncome(pool, period)
    expect(r.total).toEqual({ cur: 0, prev: 0, delta: null })
    expect(r.topups).toEqual({ cur: 0, prev: 0, delta: null })
    expect(r.topup_count).toBe(0)
    expect(r.wallet_balance).toBe(0)
    expect(r.series).toEqual([])
  })
})

describe('loadSpend', () => {
  const storeAi: StoreAiResult = {
    rows: [
      { tenant_id: T2, provider: 'anthropic', cur: true, bucket: '2026-11-03', calls: 4, cost: 7 },
      { tenant_id: T2, provider: 'google', cur: false, bucket: null, calls: 1, cost: 2 },
    ],
    features: [
      { tenant_id: T2, provider: 'anthropic', feature: 'social_caption', calls: 4, cost: 7 },
      { tenant_id: T2, provider: 'ollama', feature: 'text', calls: 1, cost: 3 },
    ],
    read: 1,
    shared: 1,
    failed: [{ slug: 'broken', error: 'boom' }],
  }
  const messaging = { marginPct: 25, sms: 7, whatsapp: 1, email: 0.05 }

  const routes = (): [RegExp, Rows | ((params: unknown[]) => Rows)][] => [
    [/SELECT s\.b::text AS bucket/, [{ bucket: '2026-11-01' }, { bucket: '2026-11-02' }, { bucket: '2026-11-03' }]],
    [
      /u\.provider, w\.tenant_id::text/,
      [
        { provider: 'anthropic', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 2, cost: '10' },
        { provider: 'anthropic', tenant_id: null, cur: true, bucket: '2026-11-02', calls: 1, cost: '4' },
        { provider: 'anthropic', tenant_id: null, cur: false, bucket: null, calls: 5, cost: '8' },
        { provider: 'google', tenant_id: null, cur: true, bucket: '2026-11-01', calls: 3, cost: '6' },
        { provider: 'ollama', tenant_id: null, cur: true, bucket: '2026-11-01', calls: 9, cost: '50' },
        { provider: 'ollama', tenant_id: null, cur: false, bucket: null, calls: 1, cost: '5' },
      ],
    ],
    [
      /u\.provider, u\.feature/,
      [
        { provider: 'anthropic', feature: 'social_caption', calls: 3, cost: '5' },
        { provider: 'anthropic', feature: 'text', calls: 1, cost: '0' },
        { provider: 'ollama', feature: 'text', calls: 2, cost: '9' },
        { provider: 'google', feature: 'embed', calls: 2, cost: '1.234' },
      ],
    ],
    [
      /AS at_plan_margin/,
      [
        { tenant_id: T1, kind: 'servers', cur: true, bucket: '2026-11-01', n: 1, billed: '12.5', at_plan_margin: '10' },
        { tenant_id: T1, kind: 'servers', cur: false, bucket: null, n: 1, billed: '6.25', at_plan_margin: '5' },
        { tenant_id: T1, kind: 'sms', cur: true, bucket: '2026-11-02', n: 3, billed: '10', at_plan_margin: '8' },
        { tenant_id: T2, kind: 'sms', cur: true, bucket: '2026-11-02', n: 2, billed: '5', at_plan_margin: '4' },
        { tenant_id: T1, kind: 'sms', cur: false, bucket: null, n: 1, billed: '5', at_plan_margin: '4' },
        { tenant_id: T1, kind: 'whatsapp', cur: true, bucket: '2026-11-03', n: 1, billed: '2.5', at_plan_margin: '2' },
      ],
    ],
    [
      /FROM message_logs ml/,
      [
        { channel: 'sms', cur: true, bucket: '2026-11-01', sends: 4, priced: 4, cost: '1.5' },
        { channel: 'email', cur: true, bucket: '2026-11-03', sends: 10, priced: 0, cost: '0.5' },
        { channel: 'sms', cur: false, bucket: null, sends: 2, priced: 0, cost: '3' },
      ],
    ],
    [
      /FROM tenant_domain_orders/,
      [
        { tenant_id: T1, cur: true, bucket: '2026-11-02', n: 1, cost: '880' },
        { tenant_id: T1, cur: false, bucket: null, n: 1, cost: '440' },
      ],
    ],
  ]

  it('totals the platform spend by line and group, leaving self-hosted AI out', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.range).toEqual(period)
    expect(s.previous_range).toEqual({ from: prevPeriod[0], to: prevPeriod[1] })
    expect(s.tenant_id).toBeNull()
    expect(s.lines.map(l => [l.key, l.cur, l.prev])).toEqual([
      ['domains', 880, 440],
      ['ai:anthropic', 21, 8],
      ['messages:sms', 12, 4],
      ['servers', 10, 5],
      ['ai:google', 6, 2],
      ['flagship_messages', 2, 3],
      ['messages:whatsapp', 2, 0],
    ])
    expect(s.lines.some(l => l.key === 'ai:ollama')).toBe(false)
    expect(s.total.cur).toBe(933)
    expect(s.total.prev).toBe(462)
    expect(s.total.delta).toBeCloseTo(471 / 462, 6)
    expect(s.groups.ai).toMatchObject({ cur: 27, prev: 10 })
    expect(s.groups.cloud).toMatchObject({ cur: 10, prev: 5 })
    expect(s.groups.messaging).toMatchObject({ cur: 16, prev: 7 })
    expect(s.groups.domains).toMatchObject({ cur: 880, prev: 440 })
    expect(s.basis).toEqual({ billed: 0, recorded: 907, estimated: 26 })
    expect(s.messaging_margin_pct).toBe(25)
  })

  it('lists AI providers, self-hosted last, and splits store from platform calls', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.ai.providers.map(p => [p.provider, p.self_hosted])).toEqual([
      ['anthropic', false],
      ['google', false],
      ['ollama', true],
    ])
    expect(s.ai.providers[0]).toEqual({
      provider: 'anthropic',
      label: 'Anthropic (Claude)',
      self_hosted: false,
      calls: 7,
      cost: { cur: 21, prev: 8, delta: 1.625 },
      billed: null,
      for_stores: 17,
      for_platform: 4,
    })
    expect(s.ai.providers[2]).toMatchObject({ calls: 9, cost: { cur: 50, prev: 5 } })
    expect(s.ai.paid).toEqual({ cur: 27, prev: 10, delta: 1.7 })
    expect(s.ai.self_hosted).toMatchObject({ cur: 50, prev: 5 })
    expect(s.ai.for_stores).toBe(17)
    expect(s.ai.for_platform).toBe(10)
    expect(s.ai.store_dbs).toEqual({ read: 1, shared: 1, failed: [{ slug: 'broken', error: 'boom' }] })
  })

  it('charts paid providers only, per bucket, ignoring the previous period', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.ai.series_keys).toEqual(['anthropic', 'google'])
    expect(s.ai.series).toEqual([
      { bucket: '2026-11-01', anthropic: 10, google: 6 },
      { bucket: '2026-11-02', anthropic: 4, google: 0 },
      { bucket: '2026-11-03', anthropic: 7, google: 0 },
    ])
    expect(s.series).toEqual([
      { bucket: '2026-11-01', out: 27.5 },
      { bucket: '2026-11-02', out: 896 },
      { bucket: '2026-11-03', out: 9.5 },
    ])
    expect(s.series.reduce((n, p) => n + p.out, 0)).toBe(s.total.cur)
  })

  it('lists AI features without self-hosted or zero-cost ones, labelled', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.ai.features).toEqual([
      { feature: 'social_caption', label: aiFeatureLabel('social_caption'), calls: 7, cost: 12, providers: ['Anthropic (Claude)'] },
      { feature: 'embed', label: aiFeatureLabel('embed'), calls: 2, cost: 1.23, providers: ['Google (Gemini, Veo)'] },
    ])
  })

  it('prices store servers at the plan margin and messages at the sheet margin', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    const line = (k: string) => s.lines.find(l => l.key === k)!
    expect(line('servers')).toMatchObject({ group: 'cloud', basis: 'estimated', cur: 10, prev: 5 })
    expect(line('messages:sms')).toMatchObject({
      label: 'Store SMS',
      group: 'messaging',
      basis: 'estimated',
      cur: 12,
      prev: 4,
      hint: '5 charged; cost is the charge less the 25% margin',
    })
    expect(line('messages:whatsapp')).toMatchObject({ label: 'Store WhatsApp', cur: 2 })
    expect(line('domains')).toMatchObject({ group: 'domains', basis: 'recorded', hint: '1 registered or renewed' })
    expect(line('ai:anthropic')).toMatchObject({ group: 'ai', basis: 'recorded', hint: '7 calls' })
  })

  it('splits the flagship messages out, estimated unless every send carried a price', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.lines.find(l => l.key === 'flagship_messages')).toMatchObject({
      group: 'messaging',
      basis: 'estimated',
      cur: 2,
      prev: 3,
      hint: "14 sends, 4 at the provider's price",
    })
    const priced = fakePool([[/FROM message_logs ml/, [{ channel: 'sms', cur: true, bucket: '2026-11-01', sends: 4, priced: 4, cost: '1.5' }]]])
    const p = await loadSpend(priced.pool, period)
    expect(p.lines.find(l => l.key === 'flagship_messages')).toMatchObject({ basis: 'recorded', cur: 1.5 })
  })

  it('attributes cost per store', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period, { storeAi, messaging })
    expect(s.per_tenant).toEqual({
      [T1]: { ai: 10, servers: 10, messaging: 10, domains: 880, fees: 0 },
      [T2]: { ai: 7, servers: 0, messaging: 4, domains: 0, fees: 0 },
    })
  })

  it('queries with the period parameters and no tenant for the whole platform', async () => {
    const { pool, calls } = fakePool(routes())
    await loadSpend(pool, period, { storeAi, messaging, usdInr: 90 })
    expect(calls).toHaveLength(8)
    const by = (re: RegExp) => calls.find(c => re.test(c.sql))!
    expect(by(/FROM outreach_calls/).params).toEqual([period.from, period.to, ...prevPeriod])
    expect(by(/FROM platform_costs/).params).toEqual([period.from, period.to, ...prevPeriod])
    expect(by(/FROM platform_costs/).sql).not.toContain('c.tenant_id =')
    expect(by(/SELECT s\.b::text AS bucket/).params).toEqual([period.from, period.to])
    expect(by(/u\.provider, w\.tenant_id::text/).params).toEqual([period.from, period.to, ...prevPeriod])
    expect(by(/u\.provider, u\.feature/).params).toEqual([period.from, period.to, prevPeriod[0]])
    expect(by(/AS at_plan_margin/).params).toEqual([period.from, period.to, ...prevPeriod])
    // logged prices are charges: the trailing factor takes the sheet's margin (25% here) back off to get our cost
    expect(by(/FROM message_logs ml/).params).toEqual([period.from, period.to, ...prevPeriod, 7, 1, 0.05, 1 / 1.25])
    expect(by(/FROM tenant_domain_orders/).params).toEqual([period.from, period.to, ...prevPeriod, 90])
    expect(by(/FROM tenant_domain_orders/).sql).toContain('COALESCE(o.usd_inr, $5::numeric)')
    expect(by(/AS at_plan_margin/).sql).toContain('p.infra_margin, 0.25)')
  })

  it('takes a plan-margin fallback and the default USD rate', async () => {
    const { pool, calls } = fakePool(routes())
    await loadSpend(pool, period, { margin: 0.3 })
    expect(calls.find(c => /AS at_plan_margin/.test(c.sql))!.sql).toContain('p.infra_margin, 0.3)')
    expect(calls.find(c => /FROM tenant_domain_orders/.test(c.sql))!.params[4]).toBe(88)
    const bad = fakePool([])
    await loadSpend(bad.pool, period, { margin: Number.NaN })
    expect(bad.calls.find(c => /AS at_plan_margin/.test(c.sql))!.sql).toContain('p.infra_margin, 0.25)')
  })

  it('scopes to one store: tenant last param, no flagship messages, other stores filtered out', async () => {
    const { pool, calls } = fakePool([
      [/SELECT s\.b::text AS bucket/, [{ bucket: '2026-11-01' }]],
      [/AS at_plan_margin/, [{ tenant_id: T1, kind: 'sms', cur: true, bucket: '2026-11-01', n: 1, billed: '10', at_plan_margin: '8' }]],
    ])
    const scoped: StoreAiResult = {
      rows: [
        { tenant_id: T1, provider: 'anthropic', cur: true, bucket: '2026-11-01', calls: 2, cost: 5 },
        { tenant_id: T2, provider: 'anthropic', cur: true, bucket: '2026-11-01', calls: 9, cost: 99 },
      ],
      features: [
        { tenant_id: T1, provider: 'anthropic', feature: 'embed', calls: 2, cost: 5 },
        { tenant_id: T2, provider: 'anthropic', feature: 'embed', calls: 9, cost: 99 },
      ],
      read: 2,
      shared: 0,
      failed: [],
    }
    const s = await loadSpend(pool, period, { tenantId: T1, storeAi: scoped, messaging })
    expect(s.tenant_id).toBe(T1)
    expect(calls.some(c => /FROM message_logs/.test(c.sql))).toBe(false)
    expect(calls).toHaveLength(6)
    expect(s.lines.some(l => l.key === 'flagship_messages')).toBe(false)
    expect(s.lines.map(l => l.key)).toEqual(['messages:sms', 'ai:anthropic'])
    expect(s.ai.paid.cur).toBe(5)
    expect(s.ai.features).toEqual([{ feature: 'embed', label: aiFeatureLabel('embed'), calls: 2, cost: 5, providers: ['Anthropic (Claude)'] }])
    expect(Object.keys(s.per_tenant)).toEqual([T1])
    expect(s.per_tenant[T1]).toMatchObject({ fees: 0 })
    const by = (re: RegExp) => calls.find(c => re.test(c.sql))!
    expect(by(/u\.provider, w\.tenant_id::text/).params).toEqual([period.from, period.to, ...prevPeriod, T1])
    expect(by(/u\.provider, w\.tenant_id::text/).sql).toContain('w.tenant_id = $5::uuid')
    expect(by(/u\.provider, u\.feature/).params).toEqual([period.from, period.to, prevPeriod[0], T1])
    expect(by(/u\.provider, u\.feature/).sql).toContain('w.tenant_id = $4::uuid')
    expect(by(/AS at_plan_margin/).params).toEqual([period.from, period.to, ...prevPeriod, T1])
    expect(by(/AS at_plan_margin/).sql).toContain('wl.tenant_id = $5::uuid')
    expect(by(/FROM tenant_domain_orders/).params).toEqual([period.from, period.to, ...prevPeriod, T1, 88])
    expect(by(/FROM tenant_domain_orders/).sql).toContain('d.tenant_id = $5::uuid')
    expect(by(/FROM tenant_domain_orders/).sql).toContain('COALESCE(o.usd_inr, $6::numeric)')
    expect(by(/FROM platform_costs/).params).toEqual([period.from, period.to, ...prevPeriod, T1])
    expect(by(/FROM platform_costs/).sql).toContain('c.tenant_id = $5::uuid')
  })

  it('drops lines that cost nothing in either period', async () => {
    const { pool } = fakePool([])
    const s = await loadSpend(pool, period)
    expect(s.lines).toEqual([])
    expect(s.total).toEqual({ cur: 0, prev: 0, delta: null })
    expect(s.ai.providers).toEqual([])
    expect(s.ai.store_dbs).toEqual({ read: 0, shared: 0, failed: [] })
    expect(s.series).toEqual([])
    expect(s.per_tenant).toEqual({})
  })

  it('uses the default messaging sheet, and never a negative margin', async () => {
    const { pool } = fakePool(routes())
    const s = await loadSpend(pool, period)
    expect(s.messaging_margin_pct).toBe(DEFAULT_MESSAGING.marginPct)
    const neg = await loadSpend(fakePool(routes()).pool, period, { messaging: { ...messaging, marginPct: -10 } })
    expect(neg.lines.find(l => l.key === 'messages:sms')!.cur).toBe(15)
  })
})

describe('loadSpend with real bills', () => {
  const MSG = { marginPct: 25, sms: 7, whatsapp: 1, email: 0.05 }
  const BUCKETS: [RegExp, Rows] = [/SELECT s\.b::text AS bucket/, [{ bucket: '2026-11-01' }, { bucket: '2026-11-02' }, { bucket: '2026-11-03' }]]
  const spend = (routes: [RegExp, Rows][], opts = {}) => loadSpend(fakePool([BUCKETS, ...routes]).pool, period, { messaging: MSG, ...opts })
  /** A platform_costs row as the bills query returns it; a previous-period row has no bucket. */
  const bill = (provider: string, service: string, category: string, amount: number, o: { cur?: boolean; bucket?: string; tenant_id?: string } = {}) => {
    const cur = o.cur ?? true
    return { provider, service, category, tenant_id: o.tenant_id ?? null, cur, bucket: cur ? o.bucket ?? '2026-11-02' : null, amount: String(amount) }
  }
  const bills = (...rows: Rows): [RegExp, Rows] => [/FROM platform_costs/, rows]
  const gateway: [RegExp, Rows] = [
    /u\.provider, w\.tenant_id::text/,
    [
      { provider: 'anthropic', tenant_id: null, cur: true, bucket: '2026-11-01', calls: 2, cost: '10' },
      { provider: 'anthropic', tenant_id: null, cur: false, bucket: null, calls: 5, cost: '8' },
    ],
  ]
  const servers = (cur = 10, prev = 5): [RegExp, Rows] => [
    /AS at_plan_margin/,
    [
      { tenant_id: T1, kind: 'servers', cur: true, bucket: '2026-11-01', n: 1, billed: '12.5', at_plan_margin: String(cur) },
      { tenant_id: T1, kind: 'servers', cur: false, bucket: null, n: 1, billed: '6', at_plan_margin: String(prev) },
    ],
  ]
  const keys = (s: Awaited<ReturnType<typeof loadSpend>>) => s.lines.map(l => l.key)
  const line = (s: Awaited<ReturnType<typeof loadSpend>>, key: string) => s.lines.find(l => l.key === key)!

  it("an AI bill replaces the gateway's per-call cost for the period it covers", async () => {
    const s = await spend([gateway, bills(bill('anthropic', 'claude', 'ai', 25), bill('google', 'gemini', 'ai', 12, { bucket: '2026-11-03' }))])
    expect(line(s, 'ai:anthropic')).toMatchObject({
      basis: 'billed',
      group: 'ai',
      cur: 25,
      prev: 8,
      hint: "the provider's bill; gateway per-call Rs 10 over 2 calls",
    })
    expect(line(s, 'ai:google')).toMatchObject({ basis: 'billed', cur: 12, prev: 0, hint: "the provider's bill" })
    expect(keys(s).some(k => k.startsWith('bill:'))).toBe(false)
    expect(s.total).toMatchObject({ cur: 37, prev: 8 })
    expect(s.groups.ai).toMatchObject({ cur: 37, prev: 8 })
    expect(s.basis).toEqual({ billed: 37, recorded: 0, estimated: 0 })
    expect(s.ai.providers.map(p => p.provider)).toEqual(['anthropic', 'google'])
    expect(s.ai.providers[0]).toMatchObject({ calls: 2, cost: { cur: 10, prev: 8 }, billed: { cur: 25, prev: 0 } })
    expect(s.ai.providers[1]).toMatchObject({ calls: 0, cost: { cur: 0, prev: 0 }, billed: { cur: 12, prev: 0 } })
    expect(s.ai.paid).toMatchObject({ cur: 37, prev: 8 })
  })

  it('charts the bill by its buckets, not the gateway calls it replaced', async () => {
    const s = await spend([gateway, bills(bill('anthropic', 'claude', 'ai', 25), bill('google', 'gemini', 'ai', 12, { bucket: '2026-11-03' }))])
    expect(s.ai.series_keys).toEqual(['anthropic', 'google'])
    expect(s.ai.series).toEqual([
      { bucket: '2026-11-01', anthropic: 0, google: 0 },
      { bucket: '2026-11-02', anthropic: 25, google: 0 },
      { bucket: '2026-11-03', anthropic: 0, google: 12 },
    ])
    expect(s.series).toEqual([
      { bucket: '2026-11-01', out: 0 },
      { bucket: '2026-11-02', out: 25 },
      { bucket: '2026-11-03', out: 12 },
    ])
    expect(s.series.reduce((n, p) => n + p.out, 0)).toBe(s.total.cur)
  })

  it('an AI bill that covers only the previous period leaves the current gateway cost', async () => {
    const s = await spend([gateway, bills(bill('anthropic', 'claude', 'ai', 30, { cur: false }))])
    expect(line(s, 'ai:anthropic')).toMatchObject({ basis: 'recorded', cur: 10, prev: 30, hint: '2 calls' })
    expect(s.basis).toEqual({ billed: 0, recorded: 10, estimated: 0 })
    expect(s.ai.providers[0]).toMatchObject({ cost: { cur: 10, prev: 8 }, billed: { cur: 0, prev: 30 } })
    expect(s.ai.series).toEqual([
      { bucket: '2026-11-01', anthropic: 10 },
      { bucket: '2026-11-02', anthropic: 0 },
      { bucket: '2026-11-03', anthropic: 0 },
    ])
  })

  it('an AI bill in both periods wins in both', async () => {
    const s = await spend([gateway, bills(bill('anthropic', 'claude', 'ai', 25), bill('anthropic', 'claude', 'ai', 30, { cur: false }))])
    expect(line(s, 'ai:anthropic')).toMatchObject({ basis: 'billed', cur: 25, prev: 30 })
  })

  it('ignores an AI bill that nets to nothing', async () => {
    const s = await spend([gateway, bills(bill('anthropic', 'claude', 'ai', 0))])
    expect(line(s, 'ai:anthropic')).toMatchObject({ basis: 'recorded', cur: 10, prev: 8 })
    expect(s.ai.providers[0].billed).toBeNull()
  })

  it('an AWS bill replaces the store-server estimate for the period it covers', async () => {
    const cur = await spend([servers(), bills(bill('aws', 'Amazon EC2', 'cloud', 40))])
    expect(line(cur, 'bill:cloud:aws:Amazon EC2')).toMatchObject({ label: 'AWS · Amazon EC2', group: 'cloud', basis: 'billed', cur: 40, prev: 0 })
    expect(line(cur, 'servers')).toMatchObject({ basis: 'estimated', cur: 0, prev: 5, hint: 'server debits at the plan margin; replaced by the bill this period' })
    expect(cur.groups.cloud).toMatchObject({ cur: 40, prev: 5 })
    expect(cur.basis).toEqual({ billed: 40, recorded: 0, estimated: 0 })
    expect(cur.series.map(p => p.out)).toEqual([0, 40, 0])

    const prev = await spend([servers(), bills(bill('aws', 'Amazon EC2', 'cloud', 20, { cur: false }))])
    expect(line(prev, 'servers')).toMatchObject({ cur: 10, prev: 0, hint: 'server debits at the plan margin; replaced by the bill last period' })

    const both = await spend([servers(), bills(bill('aws', 'Amazon EC2', 'cloud', 40), bill('aws', 'Amazon EC2', 'cloud', 20, { cur: false }))])
    expect(keys(both)).toEqual(['bill:cloud:aws:Amazon EC2'])
    expect(both.total).toMatchObject({ cur: 40, prev: 20 })
  })

  it('only an AWS bill replaces the server estimate', async () => {
    const s = await spend([servers(), bills(bill('azure', 'Virtual Machines', 'cloud', 7))])
    expect(line(s, 'servers')).toMatchObject({ cur: 10, prev: 5, hint: 'server debits at the plan margin' })
    expect(s.groups.cloud.cur).toBe(17)
    expect(s.basis).toEqual({ billed: 7, recorded: 0, estimated: 10 })
  })

  it('a messaging bill replaces every message estimate, dropping lines left empty', async () => {
    const wallet: [RegExp, Rows] = [
      /AS at_plan_margin/,
      [
        { tenant_id: T1, kind: 'sms', cur: true, bucket: '2026-11-01', n: 2, billed: '10', at_plan_margin: '8' },
        { tenant_id: T1, kind: 'sms', cur: false, bucket: null, n: 1, billed: '5', at_plan_margin: '4' },
        { tenant_id: T1, kind: 'whatsapp', cur: true, bucket: '2026-11-02', n: 1, billed: '5', at_plan_margin: '4' },
      ],
    ]
    const flagship: [RegExp, Rows] = [/FROM message_logs ml/, [{ channel: 'sms', cur: true, bucket: '2026-11-01', sends: 4, priced: 4, cost: '1.5' }]]
    const s = await spend([wallet, flagship, bills(bill('twilio', 'SMS', 'messaging', 50))])
    expect(keys(s)).toEqual(['bill:messaging:twilio:SMS', 'messages:sms'])
    expect(line(s, 'bill:messaging:twilio:SMS')).toMatchObject({ label: 'Twilio · SMS', basis: 'billed', cur: 50 })
    expect(line(s, 'messages:sms')).toMatchObject({
      cur: 0,
      prev: 4,
      hint: '2 charged; cost is the charge less the 25% margin; replaced by the bill this period',
    })
    expect(s.groups.messaging).toMatchObject({ cur: 50, prev: 4 })
    expect(s.series.map(p => p.out)).toEqual([0, 50, 0])
  })

  it('a domains bill replaces the recorded registration cost', async () => {
    const domains: [RegExp, Rows] = [
      /FROM tenant_domain_orders/,
      [
        { tenant_id: T1, cur: true, bucket: '2026-11-02', n: 1, cost: '880' },
        { tenant_id: T1, cur: false, bucket: null, n: 1, cost: '440' },
      ],
    ]
    const s = await spend([domains, bills(bill('godaddy', 'Domains', 'domains', 500))])
    expect(line(s, 'bill:domains:godaddy:Domains')).toMatchObject({ label: 'Godaddy · Domains', group: 'domains', basis: 'billed', cur: 500 })
    expect(line(s, 'domains')).toMatchObject({ cur: 0, prev: 440, hint: '1 registered or renewed; replaced by the bill this period' })
    expect(s.groups.domains).toMatchObject({ cur: 500, prev: 440 })
  })

  it('counts payment fees and other bills in their own groups', async () => {
    const s = await spend([
      bills(
        bill('razorpay', 'Subscription charge fee', 'fees', 3),
        bill('razorpay', 'Subscription charge fee', 'fees', 2, { cur: false }),
        bill('acme_labs', 'Hosting', 'other', 4),
        bill('google', '', 'other', 1)
      ),
    ])
    expect(line(s, 'bill:fees:razorpay:Subscription charge fee')).toMatchObject({
      label: 'Razorpay · Subscription charge fee',
      group: 'fees',
      basis: 'billed',
      cur: 3,
      prev: 2,
    })
    expect(line(s, 'bill:other:acme_labs:Hosting')).toMatchObject({ label: 'Acme labs · Hosting', group: 'other', cur: 4 })
    expect(line(s, 'bill:other:google:Other')).toMatchObject({ label: 'Google · Other', group: 'other', cur: 1 })
    expect(s.groups.fees).toMatchObject({ cur: 3, prev: 2 })
    expect(s.groups.other).toMatchObject({ cur: 5, prev: 0 })
    expect(s.groups.ai.cur).toBe(0)
    expect(s.total).toMatchObject({ cur: 8, prev: 2 })
    expect(s.basis).toEqual({ billed: 8, recorded: 0, estimated: 0 })
  })

  it("collapses a provider's services beyond seven into the six largest and one other line", async () => {
    const amounts = [20, 18, 16, 14, 12, 10, 3, 2, 1]
    const rows = amounts.map((n, i) => bill('aws', `Service ${i + 1}`, 'cloud', n, { bucket: i === 6 ? '2026-11-01' : i === 8 ? '2026-11-03' : '2026-11-02' }))
    rows.push(bill('aws', 'Service 9', 'cloud', 4, { cur: false }))
    const s = await spend([bills(...rows)])
    expect(keys(s)).toEqual([...[1, 2, 3, 4, 5, 6].map(i => `bill:cloud:aws:Service ${i}`), 'bill:cloud:aws:*'])
    expect(line(s, 'bill:cloud:aws:*')).toMatchObject({ label: 'AWS · other services', group: 'cloud', basis: 'billed', cur: 6, prev: 4, hint: '3 more services' })
    expect(s.total).toMatchObject({ cur: 96, prev: 4 })
    expect(s.series.map(p => p.out)).toEqual([3, 92, 1])
  })

  it('keeps seven services of a provider as they are', async () => {
    const s = await spend([bills(...Array.from({ length: 7 }, (_, i) => bill('aws', `Service ${i + 1}`, 'cloud', 7 - i)))])
    expect(s.lines).toHaveLength(7)
    expect(keys(s).includes('bill:cloud:aws:*')).toBe(false)
  })

  it('attributes tagged AWS bills to a store for servers, and its payment fees', async () => {
    const wallet: [RegExp, Rows] = [
      /AS at_plan_margin/,
      [
        { tenant_id: T1, kind: 'servers', cur: true, bucket: '2026-11-01', n: 1, billed: '12.5', at_plan_margin: '10' },
        { tenant_id: T2, kind: 'servers', cur: true, bucket: '2026-11-01', n: 1, billed: '6', at_plan_margin: '5' },
        { tenant_id: T2, kind: 'sms', cur: true, bucket: '2026-11-01', n: 1, billed: '5', at_plan_margin: '4' },
      ],
    ]
    const domains: [RegExp, Rows] = [/FROM tenant_domain_orders/, [{ tenant_id: T1, cur: true, bucket: '2026-11-02', n: 1, cost: '880' }]]
    const s = await spend([
      wallet,
      domains,
      bills(
        bill('aws', 'Amazon EC2', 'cloud', 30, { tenant_id: T1 }),
        bill('aws', 'Amazon S3', 'cloud', 100),
        bill('razorpay', 'Subscription charge fee', 'fees', 2, { tenant_id: T1 }),
        bill('razorpay', 'Wallet top-up fee', 'fees', 1, { tenant_id: T2 }),
        bill('razorpay', 'Wallet top-up fee', 'fees', 9, { tenant_id: T3, cur: false })
      ),
    ])
    expect(s.per_tenant).toEqual({
      [T1]: { ai: 0, servers: 30, messaging: 0, domains: 880, fees: 2 },
      // T2 has no tagged AWS row, so it keeps its server estimate.
      [T2]: { ai: 0, servers: 5, messaging: 4, domains: 0, fees: 1 },
    })
  })

  it('a messaging or domains bill that names a store drives its column; other stores keep their estimate', async () => {
    const wallet: [RegExp, Rows] = [
      /AS at_plan_margin/,
      [
        { tenant_id: T1, kind: 'sms', cur: true, bucket: '2026-11-01', n: 1, billed: '5', at_plan_margin: '4' },
        { tenant_id: T2, kind: 'sms', cur: true, bucket: '2026-11-01', n: 1, billed: '5', at_plan_margin: '4' },
      ],
    ]
    const domains: [RegExp, Rows] = [/FROM tenant_domain_orders/, [{ tenant_id: T1, cur: true, bucket: '2026-11-02', n: 1, cost: '880' }]]
    const s = await spend([wallet, domains, bills(bill('twilio', 'SMS', 'messaging', 7, { tenant_id: T2 }), bill('godaddy', 'Domains', 'domains', 100, { tenant_id: T1 }))])
    expect(s.per_tenant).toEqual({
      // a bill that names T2 leaves T1's estimate alone
      [T1]: { ai: 0, servers: 0, messaging: 4, domains: 100, fees: 0 },
      [T2]: { ai: 0, servers: 0, messaging: 7, domains: 0, fees: 0 },
    })
  })

  it('has no bills section when nothing was billed', async () => {
    const s = await spend([gateway])
    expect(s.basis).toEqual({ billed: 0, recorded: 10, estimated: 0 })
    expect(keys(s)).toEqual(['ai:anthropic'])
    expect(s.groups.fees).toEqual({ cur: 0, prev: 0, delta: null })
    expect(s.groups.other).toEqual({ cur: 0, prev: 0, delta: null })
  })
})

describe('loadSpend: outreach calls, credits, overhead and bill scaling', () => {
  const MSG = { marginPct: 25, sms: 7, whatsapp: 1, email: 0.05 }
  const BUCKETS: [RegExp, Rows] = [/SELECT s\.b::text AS bucket/, [{ bucket: '2026-11-01' }, { bucket: '2026-11-02' }, { bucket: '2026-11-03' }]]
  const spend = (routes: [RegExp, Rows][], opts = {}) => loadSpend(fakePool([BUCKETS, ...routes]).pool, period, { messaging: MSG, ...opts })
  const bill = (provider: string, service: string, category: string, amount: number, o: { cur?: boolean; bucket?: string; tenant_id?: string } = {}) => {
    const cur = o.cur ?? true
    return { provider, service, category, tenant_id: o.tenant_id ?? null, cur, bucket: cur ? o.bucket ?? '2026-11-02' : null, amount: String(amount) }
  }
  const bills = (...rows: Rows): [RegExp, Rows] => [/FROM platform_costs/, rows]
  const outreach = (...rows: Rows): [RegExp, Rows] => [/FROM outreach_calls/, rows]
  const call = (provider: string, cost: number, o: { cur?: boolean; bucket?: string; n?: number } = {}) => {
    const cur = o.cur ?? true
    return { provider, cur, bucket: cur ? o.bucket ?? '2026-11-01' : null, n: o.n ?? 1, cost: String(cost) }
  }
  const line = (s: Awaited<ReturnType<typeof loadSpend>>, key: string) => s.lines.find(l => l.key === key)!
  const keys = (s: Awaited<ReturnType<typeof loadSpend>>) => s.lines.map(l => l.key)

  it('adds a recorded line per outreach call provider, Twilio test calls under their own label', async () => {
    const s = await spend([outreach(call('exotel', 12), call('exotel', 3, { cur: false }), call('twilio_test', 5, { bucket: '2026-11-02' }))])
    expect(line(s, 'calls:exotel')).toMatchObject({ label: 'Outreach calls (Exotel)', group: 'messaging', basis: 'recorded', cur: 12, prev: 3 })
    expect(line(s, 'calls:twilio')).toMatchObject({ label: 'Outreach test calls (Twilio)', group: 'messaging', basis: 'recorded', cur: 5, prev: 0 })
    expect(s.groups.messaging).toMatchObject({ cur: 17, prev: 3 })
    expect(s.series.map(p => p.out)).toEqual([12, 5, 0])
  })

  it("a Twilio messaging bill replaces the test calls' cost, and Exotel's calls always stand", async () => {
    const s = await spend([outreach(call('exotel', 12), call('twilio_test', 5), call('twilio_test', 4, { cur: false })), bills(bill('twilio', 'SMS', 'messaging', 50), bill('twilio', 'SMS', 'messaging', 30, { cur: false }))])
    expect(keys(s)).toContain('calls:exotel')
    expect(line(s, 'calls:exotel')).toMatchObject({ cur: 12, prev: 0 })
    expect(s.lines.some(l => l.key === 'calls:twilio')).toBe(false)
    expect(s.groups.messaging).toMatchObject({ cur: 62, prev: 30 })
  })

  it('keeps the test calls when the bill is from another provider', async () => {
    const s = await spend([outreach(call('twilio_test', 5)), bills(bill('exotel', 'Numbers', 'messaging', 50))])
    expect(line(s, 'calls:twilio')).toMatchObject({ cur: 5 })
    const exo = await spend([outreach(call('exotel', 12)), bills(bill('exotel', 'Numbers', 'messaging', 50))])
    expect(line(exo, 'calls:exotel')).toMatchObject({ cur: 12 })
  })

  it("has no outreach call query or lines in one store's view", async () => {
    const { pool, calls } = fakePool([BUCKETS, outreach(call('exotel', 12))])
    const s = await loadSpend(pool, period, { tenantId: T1, messaging: MSG })
    expect(calls.some(c => /outreach_calls/.test(c.sql))).toBe(false)
    expect(s.lines.some(l => l.key.startsWith('calls:'))).toBe(false)
  })

  it('counts credits apart from spend, and cash out is spend plus credits', async () => {
    const s = await spend([
      bills(
        bill('anthropic', 'claude', 'ai', 300),
        bill('anthropic', 'claude', 'ai', 100, { cur: false }),
        bill('gcp', 'Startup credit', 'credits', -120),
        bill('gcp', 'Startup credit', 'credits', -50, { cur: false }),
        bill('azure', '', 'credits', -30),
        bill('aws', 'Promo', 'credits', 0)
      ),
    ])
    expect(s.lines.some(l => l.group === ('credits' as string) || l.key.startsWith('bill:credits') || l.key.startsWith('credit'))).toBe(false)
    expect(s.total).toMatchObject({ cur: 300, prev: 100 })
    expect(s.credits.lines.map(l => [l.key, l.label, l.provider, l.cur, l.prev])).toEqual([
      ['credit:gcp:Startup credit', 'Google Cloud · Startup credit', 'gcp', -120, -50],
      ['credit:azure:Credit', 'Azure · Credit', 'azure', -30, 0],
    ])
    expect(s.credits.total).toMatchObject({ cur: -150, prev: -50 })
    expect(s.cash_out).toMatchObject({ cur: 150, prev: 50 })
    expect(s.series.reduce((n, p) => n + p.out, 0)).toBe(300)
  })

  it('has no credits and cash out equals spend when none were applied', async () => {
    const s = await spend([bills(bill('anthropic', 'claude', 'ai', 40))])
    expect(s.credits).toEqual({ total: { cur: 0, prev: 0, delta: null }, lines: [] })
    expect(s.cash_out).toMatchObject({ cur: 40, prev: 0 })
  })

  it('credits do not reach a store: its bill-named costs ignore them', async () => {
    const s = await spend([bills(bill('aws', 'EC2', 'cloud', 30, { tenant_id: T1 }), bill('aws', 'Promo', 'credits', -10, { tenant_id: T1 }))])
    expect(s.per_tenant).toEqual({ [T1]: { ai: 0, servers: 30, messaging: 0, domains: 0, fees: 0 } })
    expect(s.credits.total.cur).toBe(-10)
  })

  const servers: [RegExp, Rows] = [
    /AS at_plan_margin/,
    [{ tenant_id: T1, kind: 'servers', cur: true, bucket: '2026-11-01', n: 1, billed: '12.5', at_plan_margin: '10' }],
  ]

  it("overhead is the spend no store's direct cost explains, never negative, and 0 in a store's view", async () => {
    const wholeBills = bills(bill('anthropic', 'claude', 'ai', 25))
    const s = await spend([servers, wholeBills])
    expect(s.total.cur).toBe(35)
    expect(s.overhead).toBe(25)
    const one = await spend([servers, wholeBills], { tenantId: T1 })
    expect(one.overhead).toBe(0)
    const tagged = await spend([servers, bills(bill('aws', 'EC2', 'cloud', 30, { tenant_id: T1 }))])
    expect(tagged.total.cur).toBe(30)
    expect(tagged.overhead).toBe(0)
  })

  it("scales a store's AI cost to the provider's bill, whichever the provider", async () => {
    const gw: [RegExp, Rows] = [
      /u\.provider, w\.tenant_id::text/,
      [
        { provider: 'anthropic', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 2, cost: '10' },
        { provider: 'anthropic', tenant_id: null, cur: true, bucket: '2026-11-01', calls: 2, cost: '10' },
        { provider: 'google', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 1, cost: '3' },
        { provider: 'sarvam', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 1, cost: '4' },
        { provider: 'replicate', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 1, cost: '6' },
      ],
    ]
    // anthropic: 40 billed over 20 per-call = x2; google: 9 over 3 = x3; sarvam has none; replicate's bill covers only last period
    const s = await spend([gw, bills(bill('anthropic', 'claude', 'ai', 40), bill('google', 'gemini', 'ai', 9), bill('replicate', 'r', 'ai', 99, { cur: false }))])
    expect(s.per_tenant[T1].ai).toBe(20 + 9 + 4 + 6)
  })

  it('leaves a store AI cost as recorded when the bill nets to nothing or there is no per-call cost', async () => {
    const gw: [RegExp, Rows] = [/u\.provider, w\.tenant_id::text/, [{ provider: 'anthropic', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 2, cost: '10' }]]
    expect((await spend([gw, bills(bill('anthropic', 'claude', 'ai', 0))])).per_tenant[T1].ai).toBe(10)
    const none: [RegExp, Rows] = [/u\.provider, w\.tenant_id::text/, [{ provider: 'anthropic', tenant_id: T1, cur: true, bucket: '2026-11-01', calls: 2, cost: '0' }]]
    expect((await spend([none, bills(bill('anthropic', 'claude', 'ai', 40))])).per_tenant[T1].ai).toBe(0)
  })

  it("scales each store's message estimate by the messaging bill over all estimates, the flagship's included", async () => {
    const wallet: [RegExp, Rows] = [
      /AS at_plan_margin/,
      [
        { tenant_id: T1, kind: 'sms', cur: true, bucket: '2026-11-01', n: 2, billed: '10', at_plan_margin: '8' },
        { tenant_id: T2, kind: 'sms', cur: true, bucket: '2026-11-01', n: 1, billed: '5', at_plan_margin: '4' },
      ],
    ]
    const flagship: [RegExp, Rows] = [/FROM message_logs ml/, [{ channel: 'sms', cur: true, bucket: '2026-11-01', sends: 4, priced: 4, cost: '8' }]]
    // estimates: 8 + 4 + 8 flagship = 20; a bill of 10 halves them
    const s = await spend([wallet, flagship, bills(bill('twilio', 'SMS', 'messaging', 10))])
    expect(s.per_tenant[T1].messaging).toBe(4)
    expect(s.per_tenant[T2].messaging).toBe(2)
    const plain = await spend([wallet, flagship])
    expect(plain.per_tenant[T1].messaging).toBe(8)
    expect(plain.per_tenant[T2].messaging).toBe(4)
  })
})

describe('netProfit and flowSeries', () => {
  it('is income less spend with margins, null when there is no income', () => {
    const p = netProfit({ cur: 1000, prev: 500, delta: 1 }, { cur: 400, prev: 600, delta: -0.33 })
    expect(p).toEqual({ cur: 600, prev: -100, delta: 7, margin: 0.6, margin_prev: -0.2 })
    const none = netProfit({ cur: 0, prev: 0, delta: null }, { cur: 50, prev: 0, delta: null })
    expect(none).toMatchObject({ cur: -50, prev: 0, margin: null, margin_prev: null })
  })

  it('zips income and spend by bucket, a missing spend bucket is zero', () => {
    const rows = flowSeries(
      {
        series: [
          { bucket: '2026-11-01', current: 100, previous: 0 },
          { bucket: '2026-11-02', current: 50, previous: 0 },
        ],
      },
      { series: [{ bucket: '2026-11-01', out: 30.5 }] }
    )
    expect(rows).toEqual([
      { bucket: '2026-11-01', income: 100, spend: 30.5, profit: 69.5 },
      { bucket: '2026-11-02', income: 50, spend: 0, profit: 50 },
    ])
  })
})

describe('loadStoreProfit', () => {
  const zero = { ai: 0, servers: 0, messaging: 0, domains: 0, fees: 0 }
  const billedRows = [
    { tenant_id: T1, billed: '1000' },
    { tenant_id: T2, billed: '500' },
    { tenant_id: PLATFORM_TENANT_ID, billed: '9' },
    { tenant_id: T4, billed: '0' },
  ]
  const nameRows = [
    { id: T1, name: 'Halo' },
    { id: T2, name: 'Mint' },
    { id: T3, name: 'Cost Only' },
    { id: T4, name: 'Idle' },
  ]
  const perTenant = {
    [T1]: { ai: 10, servers: 20, messaging: 5, domains: 0, fees: 0 },
    [T3]: { ...zero, ai: 100 },
    [T5]: { ...zero, ai: 1 },
    [PLATFORM_TENANT_ID]: { ...zero, ai: 5 },
  }

  it('merges billed with cost, drops the platform, unnamed and empty rows, sorts by billed', async () => {
    const { pool, calls } = fakePool([
      [/WITH r AS/, billedRows],
      [/ANY\(\$1::uuid\[\]\)/, nameRows],
    ])
    const rows = await loadStoreProfit(pool, period, { per_tenant: perTenant })
    expect(calls[0].params).toEqual([period.from, period.to])
    // A site design paid for before its store exists has no store to show it under.
    expect(calls[0].sql).toContain('r.tenant_id IS NOT NULL')
    expect(calls[1].params[0]).toEqual([T1, T2, T4, T3, T5])
    expect(rows).toEqual([
      { id: T1, name: 'Halo', billed: 1000, ai: 10, servers: 20, messaging: 5, domains: 0, fees: 0, overhead: 0, cost: 35, net: 965, margin: 0.965 },
      { id: T2, name: 'Mint', billed: 500, ...zero, overhead: 0, cost: 0, net: 500, margin: 1 },
      { id: T3, name: 'Cost Only', billed: 0, ...zero, ai: 100, overhead: 0, cost: 100, net: -100, margin: null },
    ])
  })

  it('shares overhead out by income, to stores that were billed only', async () => {
    const { pool } = fakePool([
      [/WITH r AS/, billedRows],
      [/ANY\(\$1::uuid\[\]\)/, nameRows],
    ])
    const rows = await loadStoreProfit(pool, period, { per_tenant: perTenant, overhead: 300 })
    // income is 1500 (the platform's 9 and the idle store's 0 don't count): T1 carries 2/3, T2 1/3
    expect(rows).toEqual([
      { id: T1, name: 'Halo', billed: 1000, ai: 10, servers: 20, messaging: 5, domains: 0, fees: 0, overhead: 200, cost: 235, net: 765, margin: 0.765 },
      { id: T2, name: 'Mint', billed: 500, ...zero, overhead: 100, cost: 100, net: 400, margin: 0.8 },
      { id: T3, name: 'Cost Only', billed: 0, ...zero, ai: 100, overhead: 0, cost: 100, net: -100, margin: null },
    ])
    expect(rows.reduce((n, r) => n + r.overhead, 0)).toBe(300)
  })

  it('carries no overhead when no store was billed', async () => {
    const { pool } = fakePool([
      [/WITH r AS/, [{ tenant_id: PLATFORM_TENANT_ID, billed: '9' }, { tenant_id: T3, billed: '0' }]],
      [/ANY\(\$1::uuid\[\]\)/, [{ id: T3, name: 'Cost Only' }]],
    ])
    const rows = await loadStoreProfit(pool, period, { per_tenant: { [T3]: { ...zero, ai: 100 } }, overhead: 300 })
    expect(rows).toEqual([{ id: T3, name: 'Cost Only', billed: 0, ...zero, ai: 100, overhead: 0, cost: 100, net: -100, margin: null }])
  })

  it('applies the limit', async () => {
    const { pool } = fakePool([
      [/WITH r AS/, billedRows],
      [/ANY\(\$1::uuid\[\]\)/, nameRows],
    ])
    const rows = await loadStoreProfit(pool, period, { per_tenant: perTenant }, 1)
    expect(rows.map(r => r.id)).toEqual([T1])
  })

  it('does not query names when there is nothing to name', async () => {
    const { pool, calls } = fakePool([[/WITH r AS/, [{ tenant_id: PLATFORM_TENANT_ID, billed: '5' }]]])
    expect(await loadStoreProfit(pool, period, { per_tenant: {} })).toEqual([])
    expect(calls).toHaveLength(1)
  })
})

describe('loadStoreOptions and labels', () => {
  it('maps the picker rows to strings', async () => {
    const { pool } = fakePool([
      [/FROM tenants t/, [{ id: T1, name: 'Halo', slug: 'halo', status: 'active' }, { id: T2, name: 'Mint', slug: 'mint', status: 'suspended' }]],
    ])
    expect(await loadStoreOptions(pool)).toEqual([
      { id: T1, name: 'Halo', slug: 'halo', status: 'active' },
      { id: T2, name: 'Mint', slug: 'mint', status: 'suspended' },
    ])
  })

  it('labels known providers and prettifies unknown ones', () => {
    expect(providerLabel('anthropic')).toBe('Anthropic (Claude)')
    expect(providerLabel('ollama')).toBe('Ollama (self-hosted)')
    expect(providerLabel('some_new-vendor')).toBe('Some new vendor')
  })

  it('marks the self-hosted providers and documents every bill gap', () => {
    expect([...SELF_HOSTED].sort()).toEqual(['ollama', 'paddleocr', 'razer', 'sd-webui'])
    expect(SELF_HOSTED.has('anthropic')).toBe(false)
    expect(BILL_GAPS.map(g => g.key)).toEqual(['no_api', 'fixed'])
    expect(new Set(BILL_GAPS.map(n => n.key)).size).toBe(BILL_GAPS.length)
    for (const n of BILL_GAPS) expect([n.title, n.body, n.needs].every(Boolean)).toBe(true)
  })

  it('labels billers, prettifying unknown ones', () => {
    expect(billerLabel('aws')).toBe('AWS')
    expect(billerLabel('gcp')).toBe('Google Cloud')
    expect(billerLabel('razorpay')).toBe('Razorpay')
    expect(billerLabel('some_vendor')).toBe('Some vendor')
  })
})
