import { describe, it, expect, vi } from 'vitest'
import type { Pool } from 'pg'
import { loadTenantSpend } from '@controller/lib/overviews/tenant-spend'
import { PLATFORM_TENANT_ID } from '@controller/lib/overviews/ecom-platform'
import type { StoreSpendResult } from '@controller/lib/overviews/tenant-spend-stores'

const period = { from: '2026-11-01', to: '2026-11-30' }
const FLAG = PLATFORM_TENANT_ID
const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'
const D1 = '2026-11-01'
const D2 = '2026-11-02'
const messaging = { marginPct: 40, sms: 0.2, whatsapp: 0.8, email: 0.05 }

type Rows = Record<string, unknown>[]

function fakePool(routes: [RegExp, Rows][]) {
  const calls: { sql: string; params: unknown[] }[] = []
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params })
    return { rows: routes.find(([re]) => re.test(sql))?.[1] ?? [] }
  })
  return { pool: { query } as unknown as Pool, calls }
}

const base = (over: Partial<Record<string, Rows>> = {}): [RegExp, Rows][] => [
  [/AS bucket FROM \(/, [{ bucket: D1 }, { bucket: D2 }]],
  [/AS name, t\.slug, t\.status FROM tenants t/, [
    { id: FLAG, name: 'Jeffi Stores', slug: 'jeffi', status: 'active' },
    { id: T1, name: 'Alpha', slug: 'alpha', status: 'active' },
    { id: T2, name: 'Beta', slug: 'beta', status: 'suspended' },
  ]],
  [/FROM ai_usage u LEFT JOIN w/, over.ai ?? [
    { tenant_id: FLAG, provider: 'anthropic', capability: 'text', feature: 'chat', cur: true, bucket: D1, calls: 10, cost: '100' },
    { tenant_id: FLAG, provider: 'anthropic', capability: 'text', feature: 'chat', cur: false, bucket: null, calls: 4, cost: '40' },
    { tenant_id: T1, provider: 'anthropic', capability: 'text', feature: 'product_copy', cur: true, bucket: D2, calls: 5, cost: '50' },
    { tenant_id: FLAG, provider: 'ollama', capability: 'embed', feature: 'embed', cur: true, bucket: D1, calls: 900, cost: '9' },
  ]],
  [/AS at_plan_margin/, over.wallet ?? [
    { tenant_id: T1, cat: 'infra', cur: true, bucket: D1, n: 30, billed: '125', at_plan_margin: '100' },
    { tenant_id: T1, cat: 'sms', cur: true, bucket: D1, n: 2, billed: '14', at_plan_margin: '14' },
    { tenant_id: T1, cat: 'shipping_forward', cur: true, bucket: D2, n: 1, billed: '140', at_plan_margin: '140' },
    { tenant_id: FLAG, cat: 'email', cur: true, bucket: D1, n: 100, billed: '7', at_plan_margin: '7' },
    { tenant_id: T2, cat: 'media', cur: true, bucket: D2, n: 1, billed: '1.4', at_plan_margin: '1.4' },
  ]],
  [/FROM message_logs ml/, over.unbilled ?? [
    { channel: 'whatsapp', cur: true, bucket: D1, sends: 4, priced: 1, cost: '3' },
    { channel: 'email', cur: true, bucket: D2, sends: 10, priced: 0, cost: '0.5' },
  ]],
  [/tenant_domain_orders/, over.domains ?? [{ tenant_id: T1, cur: true, bucket: D1, n: 1, cost: '800' }]],
  [/FROM platform_costs c/, over.bills ?? [
    { provider: 'anthropic', service: 'Claude', category: 'ai', tenant_id: null, cur: true, bucket: D1, amount: '300' },
    { provider: 'twilio', service: 'All Twilio usage', category: 'messaging', tenant_id: null, cur: true, bucket: D1, amount: '880' },
    { provider: 'aws', service: 'EC2', category: 'cloud', tenant_id: T1, cur: true, bucket: D1, amount: '90' },
  ]],
  [/FROM outreach_calls c/, over.calls ?? [{ provider: 'twilio_test', cur: true, bucket: D2, n: 2, cost: '4' }]],
]

const stores: StoreSpendResult = {
  rows: [{ tenant_id: T2, provider: 'google', capability: 'image', feature: 'images', cur: true, bucket: D1, calls: 3, cost: 30 }],
  read: 1,
  shared: 0,
  failed: [],
}

const load = (over?: Partial<Record<string, Rows>>) => {
  const f = fakePool(base(over))
  return { f, run: loadTenantSpend(f.pool, period, { margin: 0.25, messaging, shippingPct: 40, stores }) }
}
const row = (s: Awaited<ReturnType<typeof loadTenantSpend>>, id: string) => s.tenants.find(t => t.id === id)!
const item = (s: Awaited<ReturnType<typeof loadTenantSpend>>, id: string | null, key: string) => [...s.items, ...s.shared].find(i => i.tenant_id === id && i.key === key)

describe('loadTenantSpend', () => {
  it('counts Jeffi Stores as a store, flagged, with its own calls and sends', async () => {
    const s = await load().run
    const f = row(s, FLAG)
    expect(f.flagship).toBe(true)
    expect(f.by.ai).toBe(200)
    expect(f.by.email).toBe(5.5)
    expect(f.by.whatsapp).toBe(3)
    expect(f.by.other).toBe(4)
    expect(f.total.cur).toBe(212.5)
    expect(row(s, T1).flagship).toBe(false)
  })

  it('spreads an AI bill that names no store over the stores’ calls to that provider', async () => {
    const s = await load().run
    expect(item(s, FLAG, 'ai:anthropic:text')).toMatchObject({ cur: 200, basis: 'billed', hint: 'billShared', units: 10, buckets: { [D1]: 200, [D2]: 0 } })
    expect(item(s, T1, 'ai:anthropic:text')).toMatchObject({ cur: 100, basis: 'billed' })
    expect(s.shared.some(i => i.category === 'ai')).toBe(false)
  })

  it('keeps own-database stores’ calls as their own, recorded', async () => {
    const s = await load().run
    expect(item(s, T2, 'ai:google:image')).toMatchObject({ cur: 30, basis: 'recorded', units: 3 })
    expect(row(s, T2).by).toMatchObject({ ai: 30, whatsapp: 1 })
    expect(s.store_dbs).toEqual({ read: 1, shared: 0, failed: [] })
  })

  it('lists self-hosted AI apart and leaves it out of the totals', async () => {
    const s = await load().run
    expect(s.self_hosted).toEqual([{ tenant_id: FLAG, provider: 'ollama', label: expect.any(String), calls: 900, cost: 9 }])
    expect(s.items.some(i => i.service === 'ollama')).toBe(false)
  })

  it('lets a store’s AWS bill replace its server estimate', async () => {
    const s = await load().run
    expect(item(s, T1, 'servers')).toBeUndefined()
    expect(item(s, T1, 'bill:cloud:aws:EC2')).toMatchObject({ cur: 90, category: 'cloud', basis: 'billed' })
  })

  it('keeps the server estimate at the plan margin without a bill', async () => {
    const s = await load({ bills: [] }).run
    expect(item(s, T1, 'servers')).toMatchObject({ cur: 100, category: 'cloud', basis: 'estimated', hint: 'servers', units: 30 })
  })

  it('takes the margins off message and courier debits', async () => {
    const s = await load().run
    expect(item(s, T1, 'messages:sms')).toMatchObject({ cur: 10, category: 'sms', basis: 'estimated', hint: 'messages' })
    expect(item(s, T2, 'messages:media')).toMatchObject({ cur: 1, category: 'whatsapp' })
    expect(item(s, T1, 'courier')).toMatchObject({ cur: 100, category: 'delivery', hint: 'courier' })
    expect(s.margins).toEqual({ messaging: 40, shipping: 40 })
  })

  it('marks the flagship’s unpaid sends estimated when some have no provider price', async () => {
    const { f, run } = load()
    const s = await run
    expect(item(s, FLAG, 'sends:whatsapp')).toMatchObject({ cur: 3, basis: 'estimated', units: 4 })
    expect(item(s, FLAG, 'sends:email')).toMatchObject({ cur: 0.5, basis: 'estimated' })
    const q = f.calls.find(c => /FROM message_logs ml/.test(c.sql))!
    expect(q.params.slice(4)).toEqual([0.2, 0.8, 0.05, 1 / 1.4])
    // messaging-service's sends are already its wallet's debits.
    expect(q.sql).toContain("ml.provider IS DISTINCT FROM 'messaging'")
    expect(q.sql).toContain("(e.metadata->>'via') IS DISTINCT FROM 'messaging-service'")
  })

  it('keeps a messaging bill that names no store apart, not spread over sends', async () => {
    const s = await load().run
    expect(s.shared).toEqual([expect.objectContaining({ tenant_id: null, key: 'bill:messaging:twilio:All Twilio usage', category: 'other', basis: 'billed', cur: 880 })])
    expect(row(s, T1).by.sms).toBe(10)
  })

  it('puts domains and outreach calls under Other', async () => {
    const s = await load().run
    expect(item(s, T1, 'domains')).toMatchObject({ cur: 800, category: 'other', basis: 'recorded' })
    expect(item(s, FLAG, 'calls:twilio')).toMatchObject({ cur: 4, category: 'other', hint: 'calls' })
  })

  it('orders stores by spend and totals each by category', async () => {
    const s = await load().run
    expect(s.tenants.map(t => t.id)).toEqual([T1, FLAG, T2])
    expect(row(s, T1).total.cur).toBe(1100)
    expect(row(s, T1).by).toMatchObject({ ai: 100, cloud: 90, sms: 10, delivery: 100, other: 800, push: 0, apis: 0 })
  })

  it('reads AI features per store at the per-call cost', async () => {
    const s = await load().run
    expect(s.ai_features.map(f => [f.tenant_id, f.feature, f.cost])).toEqual([
      [FLAG, 'chat', 100],
      [T1, 'product_copy', 50],
      [T2, 'images', 30],
    ])
  })

  it('spreads an unnamed domains bill over the registrations', async () => {
    const s = await load({ bills: [{ provider: 'namecheap', service: 'Domains', category: 'domains', tenant_id: null, cur: true, bucket: D1, amount: '400' }] }).run
    expect(item(s, T1, 'domains')).toMatchObject({ cur: 400, basis: 'billed', hint: 'domainsShared' })
  })
})
