// @vitest-environment node
//
// DB-backed tests (jeffi_test): the Billing → Profitability loaders (lib/overviews/profitability) against seeded
// control-plane rows. Everything is seeded in 2020-03 (current) and 2020-02 (previous). Whole-platform numbers are
// asserted as a diff from a baseline (other tests may leave rows in the window); tenant-scoped numbers are exact.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Pool } from 'pg'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { loadIncome, loadSpend, loadStoreProfit } from '@controller/lib/overviews/profitability'

const PERIOD = { from: '2020-03-01', to: '2020-03-30' }
const P = (n: number) => `0000f1f1-0000-4000-a000-0000000000${n.toString(16).padStart(2, '0')}`
const A = P(0xa) // everything: ai, servers, sms (+ refund), domain, recharge, commission
const B = P(0xb) // ai, servers, whatsapp
const TENANTS = [A, B]
const AIU = { a: P(0x41), plat: P(0x42), ollama: P(0x43), aPrev: P(0x44), b: P(0x45) }
const ORDER = P(0x51)
const BILL_REF = 'pftest-bill'
const MESSAGING = { marginPct: 50, sms: 7, whatsapp: 1, email: 0.05 }
const OPTS = { margin: 0.25, messaging: MESSAGING }

describe.skipIf(!API_DB_ENABLED)('Profitability loaders (real DB)', () => {
  let pool: Pool
  let baseIncome: Awaited<ReturnType<typeof loadIncome>>
  let baseSpend: Awaited<ReturnType<typeof loadSpend>>

  async function cleanup() {
    const q = (sql: string, p: unknown[] = [TENANTS]) => pool.query(sql, p)
    await pool.query(`DELETE FROM platform_costs WHERE ref = $1 OR tenant_id = ANY($2::uuid[])`, [BILL_REF, TENANTS])
    await q(`DELETE FROM tenant_domain_renewals WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_domain_orders WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM wallet_ledger WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_wallets WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_transactions WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`)
    await q(`DELETE FROM ai_usage WHERE id = ANY($1::uuid[])`, [Object.values(AIU)])
  }

  const line = (s: Awaited<ReturnType<typeof loadSpend>>, key: string) => s.lines.find(l => l.key === key)
  const diff = (a: number | undefined, b: number | undefined) => (a ?? 0) - (b ?? 0)

  beforeAll(async () => {
    requireTestDb()
    pool = new Pool({ connectionString: process.env.DATABASE_URL })
    await cleanup()
    baseIncome = await loadIncome(pool, PERIOD)
    baseSpend = await loadSpend(pool, PERIOD, OPTS)

    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, created_at) VALUES
         ($1, 'pftest-a', 'Pftest Alpha', 'active', '{store}', '2020-01-05 12:00+05:30'),
         ($2, 'pftest-b', 'Pftest Beta', 'active', '{store}', '2020-01-06 12:00+05:30')`,
      [A, B]
    )
    await pool.query(`INSERT INTO tenant_wallets (tenant_id, balance) VALUES ($1, 100), ($2, 40)`, [A, B])
    // A: current window recharge, ai, infra, sms (+ a partial refund), domain; previous window sms, infra, ai.
    await pool.query(
      `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, occurred_at) VALUES
         ($1, 'recharge', NULL, 500, NULL, '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'ai', -4, $3, '2020-03-11 12:00+05:30'),
         ($1, 'debit', 'infra', -12.5, NULL, '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'sms', -10, 'msg:pf-a1', '2020-03-10 12:00+05:30'),
         ($1, 'adjustment', 'sms', 2.5, NULL, '2020-03-10 13:00+05:30'),
         ($1, 'debit', 'domain', -6, NULL, '2020-03-14 12:00+05:30'),
         ($1, 'debit', 'sms', -3, 'msg:pf-p1', '2020-02-10 12:00+05:30'),
         ($1, 'debit', 'infra', -5, NULL, '2020-02-10 12:00+05:30'),
         ($1, 'debit', 'ai', -3, $4, '2020-02-11 12:00+05:30'),
         ($2, 'debit', 'infra', -25, NULL, '2020-03-12 12:00+05:30'),
         ($2, 'debit', 'whatsapp', -3, 'msg:pf-b1', '2020-03-12 12:00+05:30'),
         ($2, 'debit', 'ai', -1, $5, '2020-03-13 12:00+05:30')`,
      [A, B, `ai:${AIU.a}`, `ai:${AIU.aPrev}`, `ai:${AIU.b}`]
    )
    await pool.query(
      `INSERT INTO tenant_transactions (tenant_id, gross_amount, tenant_share, platform_commission, status, occurred_at)
       VALUES ($1, 1000, 975, 25, 'captured', '2020-03-15 12:00+05:30')`,
      [A]
    )
    // Provider cost: one call on A's wallet, one on B's, one on the platform's own, a self-hosted one, and A's last-period call.
    await pool.query(
      `INSERT INTO ai_usage (id, feature, capability, provider, cost_inr, wallet_ref, created_at) VALUES
         ($1, 'social_caption', 'text', 'anthropic', 3, $6, '2020-03-11 12:00+05:30'),
         ($2, 'admin_agent', 'text', 'anthropic', 1.5, NULL, '2020-03-12 12:00+05:30'),
         ($3, 'text', 'text', 'ollama', 40, NULL, '2020-03-13 12:00+05:30'),
         ($4, 'social_caption', 'text', 'anthropic', 2, $7, '2020-02-11 12:00+05:30'),
         ($5, 'product_copy', 'text', 'anthropic', 0.75, $8, '2020-03-13 12:00+05:30')`,
      [AIU.a, AIU.plat, AIU.ollama, AIU.aPrev, AIU.b, `ai:${AIU.a}`, `ai:${AIU.aPrev}`, `ai:${AIU.b}`]
    )
    // Domains: a registration this period (10 USD at 80) and a renewal last period (5 USD at 80).
    await pool.query(
      `INSERT INTO tenant_domain_orders (id, tenant_id, domain, status, contact, cost_usd, usd_inr, margin, price_inr, registered_at)
       VALUES ($1, $2, 'pftest-a-profit.example.test', 'active', '{}'::jsonb, 10, 80, 0.4, 1000, '2020-03-14 12:00+05:30')`,
      [ORDER, A]
    )
    await pool.query(
      `INSERT INTO tenant_domain_renewals (order_id, tenant_id, term_expires_at, status, cost_usd, usd_inr, updated_at)
       VALUES ($1, $2, '2020-03-14 12:00+05:30', 'done', 5, 80, '2020-02-20 12:00+05:30')`,
      [ORDER, A]
    )
  })

  afterAll(async () => {
    await cleanup().catch(() => {})
    await pool.end()
  })

  it('loadIncome (scoped to one store): exact streams, series and wallet flow', async () => {
    const r = await loadIncome(pool, PERIOD, A)
    const cur = (s: string) => r.streams.find(x => x.stream === s)?.cur
    expect(cur('messaging')).toBeCloseTo(7.5, 2) // sms 10 less the 2.5 refund
    expect(cur('ai')).toBeCloseTo(4, 2)
    expect(cur('servers')).toBeCloseTo(12.5, 2)
    expect(cur('domains')).toBeCloseTo(6, 2)
    expect(cur('commission')).toBeCloseTo(25, 2)
    expect(r.total.cur).toBeCloseTo(55, 2) // the 500 recharge is not income
    expect(r.total.prev).toBeCloseTo(11, 2)
    expect(r.topups.cur).toBeCloseTo(500, 2)
    expect(r.topups.prev).toBe(0)
    expect(r.topup_count).toBe(1)
    expect(r.wallet_balance).toBeCloseTo(100, 2)
    expect(r.series).toHaveLength(30)
    expect(r.series.reduce((n, p) => n + p.current, 0)).toBeCloseTo(55, 2)
    expect(r.series.reduce((n, p) => n + p.previous, 0)).toBeCloseTo(11, 2)
  })

  it('loadIncome (whole platform): adds both stores to the baseline', async () => {
    const r = await loadIncome(pool, PERIOD)
    expect(r.total.cur - baseIncome.total.cur).toBeCloseTo(84, 2) // A 55 + B 29
    expect(r.total.prev - baseIncome.total.prev).toBeCloseTo(11, 2)
    expect(r.topups.cur - baseIncome.topups.cur).toBeCloseTo(500, 2)
    expect(r.topup_count - baseIncome.topup_count).toBe(1)
    expect(r.wallet_balance - baseIncome.wallet_balance).toBeCloseTo(140, 2)
    expect(r.series.reduce((n, p) => n + p.current, 0)).toBeCloseTo(r.total.cur, 2)
  })

  it('loadSpend (scoped to one store): AI attribution, servers at margin, sms at the sheet margin, domains', async () => {
    const s = await loadSpend(pool, PERIOD, { ...OPTS, tenantId: A })
    expect(s.tenant_id).toBe(A)
    expect(line(s, 'ai:anthropic')).toMatchObject({ cur: 3, prev: 2, hint: '1 call' })
    expect(line(s, 'servers')).toMatchObject({ cur: 10, prev: 4 }) // 12.5 / 1.25, 5 / 1.25
    expect(line(s, 'messages:sms')).toMatchObject({ cur: 5, prev: 2, hint: '1 charged; cost is the charge less the 50% margin' }) // (10 - 2.5) / 1.5, 3 / 1.5
    expect(line(s, 'domains')).toMatchObject({ cur: 800, prev: 400 })
    expect(line(s, 'flagship_messages')).toBeUndefined()
    expect(line(s, 'ai:ollama')).toBeUndefined()
    expect(s.total.cur).toBeCloseTo(818, 2)
    expect(s.total.prev).toBeCloseTo(408, 2)
    expect(s.groups.ai.cur).toBeCloseTo(3, 2)
    expect(s.groups.cloud.cur).toBeCloseTo(10, 2)
    expect(s.groups.messaging.cur).toBeCloseTo(5, 2)
    expect(s.groups.domains.cur).toBeCloseTo(800, 2)
    expect(s.ai.paid).toMatchObject({ cur: 3, prev: 2 })
    expect(s.ai.for_stores).toBe(3)
    expect(s.ai.for_platform).toBe(0)
    expect(s.ai.features).toEqual([expect.objectContaining({ feature: 'social_caption', calls: 1, cost: 3 })])
    expect(s.per_tenant).toEqual({ [A]: { ai: 3, servers: 10, messaging: 5, domains: 800, fees: 0 } })
    expect(s.series).toHaveLength(30)
    expect(s.series.reduce((n, p) => n + p.out, 0)).toBeCloseTo(818, 2)
  })

  it('loadSpend (whole platform): both stores and the platform own calls, self-hosted excluded', async () => {
    const s = await loadSpend(pool, PERIOD, OPTS)
    const d = (key: string, k: 'cur' | 'prev') => diff(line(s, key)?.[k], line(baseSpend, key)?.[k])
    expect(d('ai:anthropic', 'cur')).toBeCloseTo(5.25, 2) // A 3 + platform 1.5 + B 0.75
    expect(d('ai:anthropic', 'prev')).toBeCloseTo(2, 2)
    expect(d('servers', 'cur')).toBeCloseTo(30, 2) // A 10 + B 20
    expect(d('servers', 'prev')).toBeCloseTo(4, 2)
    expect(d('messages:sms', 'cur')).toBeCloseTo(5, 2)
    expect(d('messages:whatsapp', 'cur')).toBeCloseTo(2, 2) // 3 / 1.5
    expect(d('domains', 'cur')).toBeCloseTo(800, 2)
    expect(d('domains', 'prev')).toBeCloseTo(400, 2)
    expect(s.lines.some(l => l.key === 'ai:ollama')).toBe(false)
    expect(s.total.cur - baseSpend.total.cur).toBeCloseTo(842.25, 2)
    expect(s.total.prev - baseSpend.total.prev).toBeCloseTo(408, 2)
    expect(s.ai.self_hosted.cur - baseSpend.ai.self_hosted.cur).toBeCloseTo(40, 2)
    expect(s.ai.for_stores - baseSpend.ai.for_stores).toBeCloseTo(3.75, 2)
    expect(s.ai.for_platform - baseSpend.ai.for_platform).toBeCloseTo(1.5, 2)
    const feat = (x: typeof s, f: string) => x.ai.features.find(y => y.feature === f)?.cost
    expect(diff(feat(s, 'admin_agent'), feat(baseSpend, 'admin_agent'))).toBeCloseTo(1.5, 2)
    expect(s.ai.features.some(f => f.feature === 'text' && f.providers.includes('Ollama (self-hosted)'))).toBe(false)
    expect(s.per_tenant[A]).toEqual({ ai: 3, servers: 10, messaging: 5, domains: 800, fees: 0 })
    expect(s.per_tenant[B]).toEqual({ ai: 0.75, servers: 20, messaging: 2, domains: 0, fees: 0 })
    expect(s.series.reduce((n, p) => n + p.out, 0)).toBeCloseTo(s.total.cur, 2)
  })

  it('real bills win over estimates and records, and a hand-entered bill is prorated by the days in each period', async () => {
    const before = await loadSpend(pool, PERIOD, OPTS)
    const billed = (x: typeof before, provider: string) => x.ai.providers.find(p => p.provider === provider)?.billed?.cur ?? 0
    try {
      // A's tagged EC2 and Razorpay fee; an untagged Anthropic bill; Google for 30 days from 03-16 (15 in the period, 100 a day);
      // an 'other' bill 02-20..03-10 (10 days in each period, 100 a day).
      await pool.query(
        `INSERT INTO platform_costs (source, provider, service, category, tenant_id, day, period_end, amount, currency, fx_rate, amount_inr, ref) VALUES
           ('aws', 'aws', 'Amazon EC2', 'cloud', $1, '2020-03-10', NULL, 100, 'INR', 1, 100, $2),
           ('razorpay', 'razorpay', 'Subscription charge fee', 'fees', $1, '2020-03-15', NULL, 12, 'INR', 1, 12, $2),
           ('anthropic', 'anthropic', 'claude-test', 'ai', NULL, '2020-03-12', NULL, 100, 'INR', 1, 100, $2),
           ('manual', 'google', 'Gemini', 'ai', NULL, '2020-03-16', '2020-04-14', 3000, 'INR', 1, 3000, $2),
           ('manual', 'pfacme', '', 'other', NULL, '2020-02-20', '2020-03-10', 2000, 'INR', 1, 2000, $2)`,
        [A, BILL_REF]
      )

      const a = await loadSpend(pool, PERIOD, { ...OPTS, tenantId: A })
      expect(line(a, 'servers')).toMatchObject({ cur: 0, prev: 4 })
      expect(line(a, 'servers')?.hint).toContain('replaced by the bill')
      expect(line(a, 'bill:cloud:aws:Amazon EC2')).toMatchObject({ basis: 'billed', group: 'cloud', cur: 100 })
      expect(line(a, 'bill:fees:razorpay:Subscription charge fee')).toMatchObject({ basis: 'billed', group: 'fees', cur: 12 })
      expect(line(a, 'ai:anthropic')).toMatchObject({ basis: 'recorded', cur: 3 }) // an untagged bill is not a store's
      expect(line(a, 'messages:sms')).toMatchObject({ basis: 'estimated', cur: 5 })
      expect(a.groups.cloud.cur).toBeCloseTo(100, 2)
      expect(a.groups.fees.cur).toBeCloseTo(12, 2)
      expect(a.total.cur).toBeCloseTo(920, 2) // 3 + 100 + 5 + 800 + 12
      expect(a.total.prev).toBeCloseTo(408, 2)
      expect(a.basis).toEqual({ billed: 112, recorded: 803, estimated: 5 })
      expect(a.per_tenant).toEqual({ [A]: { ai: 3, servers: 100, messaging: 5, domains: 800, fees: 12 } })
      expect(a.series.reduce((n, p) => n + p.out, 0)).toBeCloseTo(920, 2)

      const s = await loadSpend(pool, PERIOD, OPTS)
      const d = (key: string, k: 'cur' | 'prev') => diff(line(s, key)?.[k], line(before, key)?.[k])
      expect(line(s, 'ai:anthropic')?.basis).toBe('billed')
      expect(billed(s, 'anthropic') - billed(before, 'anthropic')).toBeCloseTo(100, 2)
      expect(line(s, 'ai:anthropic')!.cur).toBeCloseTo(billed(before, 'anthropic') + 100, 2)
      const anthropic = (x: typeof s) => x.ai.providers.find(p => p.provider === 'anthropic')!.cost.cur
      expect(anthropic(s)).toBeCloseTo(anthropic(before), 2) // the gateway's per-call cost is still reported
      expect(line(s, 'ai:google')?.basis).toBe('billed')
      expect(billed(s, 'google') - billed(before, 'google')).toBeCloseTo(1500, 2) // 15 of its 30 days
      expect(line(s, 'servers')?.cur ?? 0).toBe(0)
      expect(line(s, 'servers')?.hint).toContain('replaced by the bill')
      expect(d('bill:cloud:aws:Amazon EC2', 'cur')).toBeCloseTo(100, 2)
      expect(d('bill:other:pfacme:Other', 'cur')).toBeCloseTo(1000, 2)
      expect(d('bill:other:pfacme:Other', 'prev')).toBeCloseTo(1000, 2)
      expect(d('messages:sms', 'cur')).toBeCloseTo(0, 2)
      expect(s.groups.fees.cur - before.groups.fees.cur).toBeCloseTo(12, 2)
      expect(s.groups.other.cur - before.groups.other.cur).toBeCloseTo(1000, 2)
      // A's servers come from its tagged AWS bill; B has no tagged row, so it keeps its estimate (25 / 1.25).
      // Store AI is its per-call cost scaled to the provider's bill.
      const scale = line(s, 'ai:anthropic')!.cur / anthropic(s)
      expect(s.per_tenant[A]).toEqual({ ai: Math.round(3 * scale * 100) / 100, servers: 100, messaging: 5, domains: 800, fees: 12 })
      expect(s.per_tenant[B]).toEqual({ ai: Math.round(0.75 * scale * 100) / 100, servers: 20, messaging: 2, domains: 0, fees: 0 })
      expect(s.basis.billed + s.basis.recorded + s.basis.estimated).toBeCloseTo(s.total.cur, 2)
      expect(s.series.reduce((n, p) => n + p.out, 0)).toBeCloseTo(s.total.cur, 2)
    } finally {
      await pool.query(`DELETE FROM platform_costs WHERE ref = $1`, [BILL_REF])
    }
  })

  it('loadStoreProfit: billed against the platform cost per store', async () => {
    const spend = await loadSpend(pool, PERIOD, OPTS)
    const rows = await loadStoreProfit(pool, PERIOD, spend, 100000)
    const a = rows.find(r => r.id === A)!
    const b = rows.find(r => r.id === B)!
    expect(a).toMatchObject({ name: 'Pftest Alpha', billed: 55, ai: 3, servers: 10, messaging: 5, domains: 800, fees: 0 })
    expect(a.cost).toBeCloseTo(818 + a.overhead, 2)
    expect(a.net).toBeCloseTo(55 - a.cost, 2)
    expect(a.margin).toBeCloseTo(a.net / 55, 4)
    expect(b).toMatchObject({ name: 'Pftest Beta', billed: 29, ai: 0.75, servers: 20, messaging: 2, domains: 0, fees: 0 })
    expect(b.cost).toBeCloseTo(22.75 + b.overhead, 2)
    expect(b.margin).toBeCloseTo(b.net / 29, 4)
    // Overhead is shared by income, and all of it is shared.
    expect(a.overhead / 55).toBeCloseTo(b.overhead / 29, 2)
    expect(Math.abs(rows.reduce((n, r) => n + r.overhead, 0) - spend.overhead)).toBeLessThanOrEqual(0.01 * rows.length)
    expect(rows.indexOf(a)).toBeLessThan(rows.indexOf(b))
    const billed = rows.map(r => r.billed)
    expect(billed).toEqual([...billed].sort((x, y) => y - x))
  })
})
