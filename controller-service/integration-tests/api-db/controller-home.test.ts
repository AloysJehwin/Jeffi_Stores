// @vitest-environment node
//
// DB-backed tests (jeffi_test): the controller Overview loaders (lib/overviews/controller-home) against seeded
// control-plane rows. Everything is seeded in 2020-03 (current) and 2020-02 (previous) so absolute period numbers
// are exact; point-in-time numbers (status counts, attention, infra, MRR) are asserted as a diff from a baseline.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { Pool } from 'pg'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import {
  loadStores,
  loadRevenue,
  loadUsage,
  loadAttention,
  loadInfra,
  loadActivity,
  loadTopStores,
} from '@controller/lib/overviews/controller-home'

const PERIOD = { from: '2020-03-01', to: '2020-03-30' }
const P = (n: number) => `0000c0de-0000-4000-a000-0000000000${n.toString(16).padStart(2, '0')}`
const A = P(0xa) // active, has everything
const B = P(0xb) // provisioning, pending KYC
const C = P(0xc) // suspended, unverified DLT
const OWNER = P(0x01)
const TENANTS = [A, B, C]
const ML_ID = P(0x31)
const AI_ID = P(0x32)
const REGION = 'ovtest-region-1'
const ASKED = P(0x41) // asked on a call, nobody answered
const ANSWERED = P(0x42)
const LEADS = [ASKED, ANSWERED, P(0x43), P(0x44)] // the last two are a store owner (answered in the owner inbox) and a shopper (in the bell)

describe.skipIf(!API_DB_ENABLED)('controller Overview loaders (real DB)', () => {
  let pool: Pool
  let base: {
    stores: Awaited<ReturnType<typeof loadStores>>
    revenue: Awaited<ReturnType<typeof loadRevenue>>
    attention: Awaited<ReturnType<typeof loadAttention>>
    infra: Awaited<ReturnType<typeof loadInfra>>
  }

  async function cleanup() {
    const q = (sql: string, p: unknown[] = [TENANTS]) => pool.query(sql, p)
    await q(`DELETE FROM billing_charges WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM billing_subscriptions WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM wallet_ledger WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_wallets WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_transactions WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM provisioning_jobs WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_infra WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_kyc WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenant_service_approvals WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM sms_dlt WHERE tenant_id = ANY($1::uuid[])`)
    await q(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`)
    await q(`DELETE FROM owners WHERE id = $1`, [OWNER])
    await q(`DELETE FROM message_logs WHERE id = $1`, [ML_ID])
    await q(`DELETE FROM ai_usage WHERE id = $1`, [AI_ID])
    await q(`DELETE FROM outreach_events WHERE contact_id = ANY($1::uuid[])`, [LEADS])
    await q(`DELETE FROM outreach_contacts WHERE id = ANY($1::uuid[])`, [LEADS])
  }

  beforeAll(async () => {
    requireTestDb()
    pool = new Pool({ connectionString: process.env.DATABASE_URL })
    await cleanup()
    base = {
      stores: await loadStores(pool, PERIOD),
      revenue: await loadRevenue(pool, PERIOD),
      attention: await loadAttention(pool),
      infra: await loadInfra(pool),
    }

    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, created_at) VALUES
         ($1, 'ovtest-a', 'Ovtest Alpha', 'active', '{store}', '2020-03-05 12:00+05:30'),
         ($2, 'ovtest-b', 'Ovtest Beta', 'provisioning', '{store}', '2020-03-06 12:00+05:30'),
         ($3, 'ovtest-c', 'Ovtest Gamma', 'suspended', '{store}', '2020-02-10 12:00+05:30')`,
      [A, B, C]
    )
    await pool.query(`INSERT INTO owners (id, email) VALUES ($1, 'ovtest-owner@example.test')`, [OWNER])
    await pool.query(`INSERT INTO tenant_kyc (tenant_id, owner_id, status) VALUES ($1, $2, 'pending')`, [B, OWNER])
    await pool.query(`INSERT INTO sms_dlt (tenant_id, provider, verified) VALUES ($1, 'msg91', false)`, [C])
    await pool.query(`INSERT INTO tenant_infra (tenant_id, region) VALUES ($1, $2)`, [A, REGION])
    await pool.query(`INSERT INTO tenant_wallets (tenant_id, balance) VALUES ($1, 100)`, [A])
    // A went live in the current window; B is queued (updated_at = now, so not "stuck").
    await pool.query(
      `INSERT INTO provisioning_jobs (tenant_id, status, created_at, updated_at) VALUES
         ($1, 'done', '2020-03-08 12:00+05:30', '2020-03-08 12:00+05:30'),
         ($2, 'pending', now(), now())`,
      [A, B]
    )
    // Wallet: current window (recharge + six debits), previous window (sms + infra).
    await pool.query(
      `INSERT INTO wallet_ledger (tenant_id, entry_type, category, amount, external_ref, occurred_at) VALUES
         ($1, 'recharge', NULL, 500, NULL, '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'sms', -2, 'msg:a1', '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'whatsapp', -3, 'msg:a2', '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'email', -1, 'pub:b1', '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'ai', -4, 'ai:c1', '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'infra', -10, NULL, '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'domain', -6, NULL, '2020-03-10 12:00+05:30'),
         ($1, 'debit', 'sms', -1, 'msg:p1', '2020-02-10 12:00+05:30'),
         ($1, 'debit', 'infra', -5, NULL, '2020-02-10 12:00+05:30')`,
      [A]
    )
    const lines = JSON.stringify([
      { kind: 'store_plan', amountPaise: 100000 },
      { kind: 'ad_free', amountPaise: 50000 },
    ])
    const sub = await pool.query(
      `INSERT INTO billing_subscriptions (tenant_id, razorpay_subscription_id, status, is_current, amount_paise, lines)
       VALUES ($1, 'sub_ovtest_1', 'active', true, 150000, $2::jsonb) RETURNING id`,
      [A, lines]
    )
    await pool.query(
      `INSERT INTO billing_charges (tenant_id, subscription_id, razorpay_payment_id, amount_paise, lines, charged_at)
       VALUES ($1, $2, 'pay_ovtest_1', 150000, $3::jsonb, '2020-03-12 12:00+05:30')`,
      [A, sub.rows[0].id, lines]
    )
    await pool.query(
      `INSERT INTO tenant_transactions (tenant_id, gross_amount, tenant_share, platform_commission, status, occurred_at)
       VALUES ($1, 1000, 975, 25, 'captured', '2020-03-15 12:00+05:30')`,
      [A]
    )
    await pool.query(
      `INSERT INTO message_logs (id, channel, direction, to_number, sent_at) VALUES ($1, 'sms', 'outbound', '+910000000000', '2020-03-11 12:00+05:30')`,
      [ML_ID]
    )
    await pool.query(
      `INSERT INTO ai_usage (id, feature, capability, provider, cost_inr, created_at) VALUES ($1, 'ovtest', 'text', 'test', 1.5, '2020-03-11 12:00+05:30')`,
      [AI_ID]
    )
    await pool.query(
      `INSERT INTO outreach_contacts (id, program, phone, business_name, kind, source) VALUES
         ($1, 'showcase-offer', '+919800000041', 'Ovtest Asked', 'lead', 'ovtest'), ($2, 'showcase-offer', '+919800000042', 'Ovtest Answered', 'lead', 'ovtest'),
         ($3, 'showcase-offer', '+919800000043', 'Ovtest Owner', 'owner', 'ovtest'), ($4, 'store', '+919800000044', NULL, 'shopper', 'ovtest')`,
      LEADS
    )
    await pool.query(
      `INSERT INTO outreach_events (contact_id, kind, data) VALUES
         ($1, 'team_question', '{"question": "Price?"}'), ($2, 'team_question', '{"question": "Price?"}'), ($2, 'question_answered', '{}'), ($3, 'team_question', '{"question": "Price?"}'), ($4, 'team_question', '{"question": "Where is it?"}')`,
      LEADS
    )
  })

  afterAll(async () => {
    await cleanup().catch(() => {})
    await pool.end()
  })

  it('loadRevenue: streams, totals, wallet and series', async () => {
    const r = await loadRevenue(pool, PERIOD)
    const cur = (s: string) => r.streams.find(x => x.stream === s)?.cur
    expect(cur('store_plan')).toBeCloseTo(1000, 2)
    expect(cur('ad_free')).toBeCloseTo(500, 2)
    expect(cur('messaging')).toBeCloseTo(6, 2)
    expect(cur('ai')).toBeCloseTo(4, 2)
    expect(cur('servers')).toBeCloseTo(10, 2)
    expect(cur('domains')).toBeCloseTo(6, 2)
    expect(cur('commission')).toBeCloseTo(25, 2)
    const sum = r.streams.reduce((n, s) => n + s.cur, 0)
    expect(r.total.cur).toBeCloseTo(sum, 2)
    expect(r.total.cur).toBeCloseTo(1551, 2) // recharge (500) is not revenue
    expect(r.total.prev).toBeCloseTo(6, 2) // previous: sms 1 + infra 5
    expect(r.total.delta).not.toBeNull()
    expect(r.wallet.topups.cur).toBeCloseTo(500, 2)
    expect(r.wallet.spend.cur).toBeCloseTo(26, 2)
    expect(r.series).toHaveLength(30)
    expect(r.series.reduce((n, p) => n + p.current, 0)).toBeCloseTo(r.total.cur, 2)
    expect(r.mrr - base.revenue.mrr).toBeCloseTo(1500, 2)
    expect(r.wallet.balance - base.revenue.wallet.balance).toBeCloseTo(100, 2)
  })

  it('loadUsage: messages by channel and source, AI calls', async () => {
    const u = await loadUsage(pool, PERIOD)
    const ch = (c: string) => u.messages.channels.find(x => x.channel === c)
    expect(ch('sms')).toMatchObject({ stores: 1, api: 0, flagship: 1, total: 2, prev: 1 })
    expect(ch('whatsapp')).toMatchObject({ stores: 1, api: 0, flagship: 0, total: 1 })
    expect(ch('email')).toMatchObject({ stores: 0, api: 1, flagship: 0, total: 1 })
    expect(u.messages.total.cur).toBe(4)
    expect(u.messages.sources).toEqual({ stores: 2, api: 1, flagship: 1 })
    expect(u.ai.store_calls.cur).toBe(1)
    expect(u.ai.platform_calls.cur).toBe(1)
    expect(u.ai.platform_cost.cur).toBeCloseTo(1.5, 2)
    expect(u.ai.by_capability).toContainEqual({ capability: 'text', calls: 1, cost: 1.5 })
    expect(u.series).toHaveLength(30)
    expect(u.series.reduce((n, p) => n + p.messages, 0)).toBe(4)
    expect(u.series.reduce((n, p) => n + p.ai, 0)).toBe(2)
  })

  it('loadStores: signups, status deltas, went live', async () => {
    const s = await loadStores(pool, PERIOD)
    expect(s.signups.cur).toBe(2)
    expect(s.signups.prev).toBe(1)
    expect(s.store_signups.cur).toBe(2)
    expect(s.converted.cur).toBe(1)
    expect(s.conversion.cur).toBeCloseTo(0.5, 5)
    expect(s.went_live.cur).toBeGreaterThanOrEqual(1)
    expect(s.series).toHaveLength(30)
    expect(s.series.reduce((n, p) => n + p.current, 0)).toBe(2)
    expect(s.series.reduce((n, p) => n + p.previous, 0)).toBe(1)
    const d = (k: keyof typeof s.status) => s.status[k] - base.stores.status[k]
    expect(d('total')).toBe(3)
    expect(d('live')).toBe(1)
    expect(d('provisioning')).toBe(1)
    expect(d('setting_up')).toBe(1)
    expect(d('suspended')).toBe(1)
    expect(d('in_review')).toBe(1)
  })

  it('loadAttention: pending KYC and unverified DLT name the seeded tenants', async () => {
    const items = await loadAttention(pool)
    for (const [key, name] of [
      ['kyc_pending', 'Ovtest Beta'],
      ['dlt_unverified', 'Ovtest Gamma'],
    ] as const) {
      const item = items.find(i => i.key === key)
      expect(item, key).toBeTruthy()
      const before = base.attention.find(i => i.key === key)
      // sub lists three names then "and N more", so with other rows present only the title count proves ours.
      if (!before) expect(item!.sub).toContain(name)
      else expect((item!.sub ?? '').includes(name) || item!.title !== before.title).toBe(true)
    }
  })

  it('loadAttention: one question asked on a call waits; an answered one, an owner\'s and a shopper\'s do not', async () => {
    const waiting = (items: typeof base.attention) => items.find(i => i.key === 'open_question')
    const item = waiting(await loadAttention(pool))
    const before = waiting(base.attention)
    expect(item!.count! - (before?.count ?? 0)).toBe(1)
    if (!before) expect(item).toMatchObject({ sub: '', href: `/workflows/contacts/${ASKED}` })
  })

  it('loadInfra: region row and provisioning queue', async () => {
    const i = await loadInfra(pool)
    expect(i.regions.find(r => r.region === REGION)).toMatchObject({ stores: 1, live: 1, dedicated: 0 })
    const np = (x: typeof i) => x.regions.find(r => r.region === 'Not provisioned')?.stores ?? 0
    expect(np(i) - np(base.infra)).toBe(2) // B (provisioning) and C (suspended) have no tenant_infra row
    expect(i.stores - base.infra.stores).toBe(3)
    expect(i.queue.pending - base.infra.queue.pending).toBe(1)
  })

  it('loadActivity: signup, live, payment and topup rows', async () => {
    const rows = await loadActivity(pool, 100000)
    const find = (kind: string, id: string) => rows.find(r => r.kind === kind && r.tenant_id === id)
    expect(find('signup', A)?.name).toBe('Ovtest Alpha')
    expect(find('signup', B)).toBeTruthy()
    expect(find('signup', C)).toBeTruthy()
    expect(find('live', A)).toBeTruthy()
    expect(find('payment', A)?.amount).toBeCloseTo(1500, 2)
    expect(find('topup', A)?.amount).toBeCloseTo(500, 2)
    expect(find('topup', A)?.at).toBe(new Date('2020-03-10T12:00:00+05:30').toISOString())
    const ats = rows.map(r => Date.parse(r.at))
    expect(ats).toEqual([...ats].sort((a, b) => b - a))
  })

  it('loadTopStores: revenue ranking and usage counts', async () => {
    const t = await loadTopStores(pool, PERIOD)
    expect(t.by_revenue[0]).toMatchObject({ id: A, name: 'Ovtest Alpha' })
    expect(t.by_revenue[0].cur).toBeCloseTo(1551, 2)
    expect(t.by_revenue[0].prev).toBeCloseTo(6, 2)
    expect(t.by_revenue[0].delta).not.toBeNull()
    const u = t.by_usage.find(x => x.id === A)
    expect(u).toMatchObject({ messages: 3, ai: 1, total: 4, prev: 1 })
  })
})
