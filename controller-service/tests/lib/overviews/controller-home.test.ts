import { describe, it, expect, vi } from 'vitest'
import type { Pool } from 'pg'
import {
  HOME_ATTENTION_KINDS,
  REVENUE_ROWS_SQL,
  STREAM_GROUP,
  STREAM_LABEL,
  REVENUE_STREAMS,
  alignSeries,
  channelUsage,
  loadActivity,
  loadAttention,
  loadInfra,
  loadRevenue,
  loadStores,
  loadTopStores,
  loadUsage,
  revenueStreams,
} from '@controller/lib/overviews/controller-home'
import { PLATFORM_TENANT_ID, buildAttention } from '@controller/lib/overviews/ecom-platform'
import { PAID_DESIGNS_SQL } from '@controller/lib/site-studio/paid-designs'

const period = { from: '2026-11-01', to: '2026-11-30' }
const prevPeriod = ['2026-10-02', '2026-10-31']

/** A pool whose query answers by the first matching SQL fragment; records every call. */
function fakePool(routes: [RegExp, Record<string, unknown>[] | ((params: unknown[]) => Record<string, unknown>[])][]) {
  const calls: { sql: string; params: unknown[] }[] = []
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params })
    const hit = routes.find(([re]) => re.test(sql))
    const rows = hit ? (typeof hit[1] === 'function' ? hit[1](params) : hit[1]) : []
    return { rows }
  })
  return { pool: { query } as unknown as Pool, calls }
}

describe('series and stream maths', () => {
  it('zips the previous period onto the current one by position', () => {
    expect(alignSeries([{ bucket: '2026-11-01', v: 10.006 }, { bucket: '2026-11-02', v: 2 }], [{ v: 4 }])).toEqual([
      { bucket: '2026-11-01', current: 10.01, previous: 4 },
      { bucket: '2026-11-02', current: 2, previous: 0 },
    ])
  })

  it('keeps streams that billed in either period, biggest first, with group and grand totals', () => {
    const r = revenueStreams([
      { stream: 'messaging', cur: '200', prev: '100' },
      { stream: 'store_plan', cur: 1000, prev: 0 },
      { stream: 'commission', cur: 0, prev: 50 },
      { stream: 'ai', cur: 0, prev: 0 },
      { stream: 'unknown', cur: 999, prev: 0 },
    ])
    expect(r.streams.map(s => s.stream)).toEqual(['store_plan', 'messaging', 'commission'])
    expect(r.streams[1]).toMatchObject({ label: 'Messaging', group: 'usage', cur: 200, prev: 100, delta: 1 })
    expect(r.streams[0].delta).toBeNull()
    expect(r.total).toEqual({ cur: 1200, prev: 150, delta: 7 })
    expect(r.groups.subscriptions).toEqual({ cur: 1000, prev: 0, delta: null })
    expect(r.groups.commission).toEqual({ cur: 0, prev: 50, delta: -1 })
  })

  it('labels and groups every stream', () => {
    for (const s of REVENUE_STREAMS) {
      expect(STREAM_LABEL[s]).toBeTruthy()
      expect(['subscriptions', 'usage', 'commission']).toContain(STREAM_GROUP[s])
    }
  })

  it('folds per-source message counts into one row per channel', () => {
    const rows = channelUsage([
      { channel: 'sms', source: 'stores', cur: 3, prev: 2 },
      { channel: 'sms', source: 'flagship', cur: '2', prev: 0 },
      { channel: 'email', source: 'api', cur: 9, prev: 0 },
      { channel: 'whatsapp', source: 'stores', cur: 0, prev: 0 },
      { channel: '', source: 'stores', cur: 1, prev: 1 },
    ])
    expect(rows.map(r => r.channel)).toEqual(['email', 'sms', 'other'])
    expect(rows[1]).toEqual({ channel: 'sms', stores: 3, api: 0, flagship: 2, total: 5, prev: 2, delta: 1.5 })
    expect(rows[0].delta).toBeNull()
  })

  it('maps wallet categories onto streams and leaves top-ups out of revenue', () => {
    expect(REVENUE_ROWS_SQL).toContain(`WHEN 'infra' THEN 'servers'`)
    expect(REVENUE_ROWS_SQL).toContain(`WHEN 'showcase' THEN 'showcase_site'`)
    expect(REVENUE_ROWS_SQL).toContain(`wl.entry_type <> 'recharge'`)
    expect(REVENUE_ROWS_SQL).not.toContain(`'shipping`)
  })

  it('adds up store commission from rupee rows only', () => {
    expect(REVENUE_ROWS_SQL).toContain(`AND x.currency = 'INR'`)
  })

  it('counts each paid site design once, at the time it was paid, store or not', () => {
    expect(REVENUE_ROWS_SQL).toContain(`SELECT d.at, d.tenant_id, 'site_design', d.amount`)
    expect(REVENUE_ROWS_SQL).toContain(`d.tenant_id IS DISTINCT FROM '${PLATFORM_TENANT_ID}'`)
    expect(PAID_DESIGNS_SQL).toContain(`(p.e->>'paidAt')::timestamptz AS at`)
    expect(PAID_DESIGNS_SQL).toContain(`p.e->>'payment' IS NOT NULL`)
    // Free with a coupon: no payment, so no revenue and no fee to look up at Razorpay.
    expect(PAID_DESIGNS_SQL).toContain(`(p.e->>'inr')::numeric > 0`)
  })
})

describe('needs attention', () => {
  it('links DLT senders to the store numbers tab, or the flagship numbers page', () => {
    const k = HOME_ATTENTION_KINDS.dlt_unverified
    expect(k.href({ id: 't1' })).toBe('/tenants/t1?tab=numbers')
    expect(k.href({ id: PLATFORM_TENANT_ID })).toBe('/providers/numbers')
    expect(k.href(null)).toBe('/tenants?tab=list')
    expect(k.title(2)).toBe('2 SMS senders waiting for DLT verification')
    expect(HOME_ATTENTION_KINDS.billing_halted.href({ id: 't2' })).toBe('/billing/t2')
    expect(HOME_ATTENTION_KINDS.billing_halted.title(1)).toBe('1 workspace whose subscription payment failed (halted)')
  })

  it('counts the people waiting for an answer from a call, and opens the one or the list of them', () => {
    const k = HOME_ATTENTION_KINDS.open_question
    expect(k.title(1)).toBe('1 person asked something on a call and waits for our answer')
    expect(k.title(3)).toBe('3 people asked something on a call and wait for our answer')
    expect(k.href({ id: 'k1' })).toBe('/workflows/contacts/k1')
    expect(k.href(null)).toBe('/workflows?tab=contacts&open_question=true')
    const [item] = buildAttention(['k1', 'k2', 'k3', 'k4'].map(id => ({ kind: 'open_question', id, name: '' })), 'overview', HOME_ATTENTION_KINDS)
    expect(item).toMatchObject({ title: k.title(4), sub: '' })
  })

  it('takes every kind on the overview, still filters the platform pages, and skips unknown kinds', () => {
    const rows = [
      { kind: 'wallet_low', id: 'a', name: 'A' },
      { kind: 'kyc_pending', id: 'b', name: 'B' },
      { kind: 'dlt_unverified', id: 'c', name: 'C' },
      { kind: 'nope', id: 'd', name: 'D' },
    ]
    expect(buildAttention(rows, 'overview', HOME_ATTENTION_KINDS).map(i => i.key)).toEqual(['kyc_pending', 'dlt_unverified', 'wallet_low'])
    expect(buildAttention(rows, 'billing').map(i => i.key)).toEqual(['wallet_low'])
    expect(buildAttention(rows, 'overview').map(i => i.key)).toEqual(['kyc_pending', 'wallet_low'])
  })

  it('merges the platform rows with the overview-only rows', async () => {
    const { pool, calls } = fakePool([
      [/'billing_halted'/, [{ kind: 'dlt_unverified', id: PLATFORM_TENANT_ID, name: 'The flagship' }]],
      [/'failed_payment'/, [{ kind: 'failed_payment', id: 't1', name: 'Halo' }, { kind: 'failed_payment', id: 't2', name: 'Mint' }]],
    ])
    const items = await loadAttention(pool)
    expect(calls).toHaveLength(2)
    expect(items).toEqual([
      { key: 'failed_payment', severity: 'critical', title: '2 stores with a failed subscription payment (halted)', sub: 'Halo, Mint', href: '/billing?tab=list', count: 2, names: 'Halo, Mint' },
      { key: 'dlt_unverified', severity: 'warning', title: '1 SMS sender waiting for DLT verification', sub: 'The flagship', href: '/providers/numbers', count: 1, names: 'The flagship' },
    ])
  })
})

describe('loadStores', () => {
  it('maps status counts, signups, conversion and the signup series', async () => {
    const { pool, calls } = fakePool([
      [
        /AS went_live/,
        [
          {
            total: 9, live: 4, setting_up: 2, provisioning: 1, in_review: 1, suspended: 1, churned: 1, rejected: 1,
            signups: 4, signups_prev: 2, store_signups: 4, store_signups_prev: 2, converted: 2, converted_prev: 2, went_live: 3, went_live_prev: 0,
          },
        ],
      ],
      [/LEFT JOIN tenants t ON/, params => (params[0] === period.from ? [{ bucket: '2026-11-01', v: 3 }, { bucket: '2026-11-02', v: 1 }] : [{ bucket: '2026-10-02', v: 2 }])],
    ])
    const s = await loadStores(pool, period)
    expect(calls[0].params).toEqual([period.from, period.to, ...prevPeriod])
    expect(calls[2].params).toEqual(prevPeriod)
    expect(s.status).toEqual({ total: 9, live: 4, setting_up: 2, provisioning: 1, in_review: 1, suspended: 1, churned: 1, rejected: 1 })
    expect(s.signups).toEqual({ cur: 4, prev: 2, delta: 1 })
    expect(s.conversion).toEqual({ cur: 0.5, prev: 1, delta: -0.5 })
    expect(s.went_live).toEqual({ cur: 3, prev: 0, delta: null })
    expect(s.series).toEqual([
      { bucket: '2026-11-01', current: 3, previous: 2 },
      { bucket: '2026-11-02', current: 1, previous: 0 },
    ])
    expect(s.bucket).toBe('day')
  })

  it('has no conversion without store signups', async () => {
    const { pool } = fakePool([[/AS went_live/, [{}]]])
    const s = await loadStores(pool, period)
    expect(s.conversion).toEqual({ cur: null, prev: null, delta: null })
    expect(s.status.total).toBe(0)
  })
})

describe('loadRevenue', () => {
  it('builds streams, the compare series, wallet flow and MRR', async () => {
    const { pool } = fakePool([
      [/r\.stream,/, [{ stream: 'store_plan', cur: 1000, prev: 500 }, { stream: 'ai', cur: 20, prev: 0 }]],
      [/AS legacy_mrr/, [{ legacy_mrr: 999, billing_mrr: '1500.5', wallet_balance: 320 }]],
      [/AS topup_count/, [{ topups: 500, topups_prev: 250, topup_count: 2, spend: 120, spend_prev: 0 }]],
      [/AS topups, COALESCE\(s\.spend/, [{ bucket: '2026-11-01', topups: 500, spend: 120 }]],
      [/SUM\(r\.amount\) AS v/, params => (params[0] === period.from ? [{ bucket: '2026-11-01', v: 1020 }] : [{ bucket: '2026-10-02', v: 500 }])],
    ])
    const r = await loadRevenue(pool, period)
    expect(r.streams.map(s => [s.stream, s.cur])).toEqual([
      ['store_plan', 1000],
      ['ai', 20],
    ])
    expect(r.total).toEqual({ cur: 1020, prev: 500, delta: 1.04 })
    expect(r.series).toEqual([{ bucket: '2026-11-01', current: 1020, previous: 500 }])
    expect(r.mrr).toBe(2499.5)
    expect(r.wallet).toEqual({
      topups: { cur: 500, prev: 250, delta: 1 },
      topup_count: 2,
      spend: { cur: 120, prev: 0, delta: null },
      balance: 320,
      series: [{ bucket: '2026-11-01', topups: 500, spend: 120 }],
    })
  })
})

describe('loadUsage', () => {
  it('splits messages by channel and source and sums AI calls', async () => {
    const { pool } = fakePool([
      [/AS source/, [
        { channel: 'sms', source: 'stores', cur: 4, prev: 1 },
        { channel: 'email', source: 'api', cur: 2, prev: 0 },
        { channel: 'sms', source: 'flagship', cur: 6, prev: 3 },
      ]],
      [/AS platform_errors/, [{ store_calls: 3, store_calls_prev: 1, store_count: 2, billed: 4.5, billed_prev: 1, platform_calls: 10, platform_calls_prev: 5, platform_cost: 2.25, platform_cost_prev: 1, platform_errors: 1 }]],
      [/AS capability/, [{ capability: 'text', calls: 8, cost: '2.00' }]],
      [/AS messages, COALESCE\(ai\.v/, params => (params[0] === period.from ? [{ bucket: '2026-11-01', messages: 12, ai: 13 }] : [{ bucket: '2026-10-02', messages: 4, ai: 6 }])],
    ])
    const u = await loadUsage(pool, period)
    expect(u.messages.total).toEqual({ cur: 12, prev: 4, delta: 2 })
    expect(u.messages.sources).toEqual({ stores: 4, api: 2, flagship: 6 })
    expect(u.messages.channels.map(c => [c.channel, c.total])).toEqual([
      ['sms', 10],
      ['email', 2],
    ])
    expect(u.ai.calls.cur).toBe(13)
    expect(u.ai.calls.prev).toBe(6)
    expect(u.ai.calls.delta).toBeCloseTo(7 / 6)
    expect(u.ai.store_count).toBe(2)
    expect(u.ai.platform_errors).toBe(1)
    expect(u.ai.by_capability).toEqual([{ capability: 'text', calls: 8, cost: 2 }])
    expect(u.series).toEqual([{ bucket: '2026-11-01', messages: 12, messages_prev: 4, ai: 13, ai_prev: 6 }])
  })
})

describe('loadInfra', () => {
  it('counts pooled against dedicated and reads the queue', async () => {
    const { pool } = fakePool([
      [/AS region/, [{ region: 'ap-south-1', stores: 3, live: 2, dedicated: 1 }, { region: 'Not provisioned', stores: 1, live: 0, dedicated: 0 }]],
      [/AS oldest_minutes/, [{ pending: 2, running: 1, stuck: 1, oldest_minutes: '42.6' }]],
    ])
    const i = await loadInfra(pool)
    expect(i).toMatchObject({ stores: 4, dedicated: 1, pooled: 3, queue: { pending: 2, running: 1, stuck: 1, oldest_minutes: 43 } })
    expect(i.regions[0]).toEqual({ region: 'ap-south-1', stores: 3, live: 2, dedicated: 1 })
  })

  it('has no oldest job when the queue is empty', async () => {
    const { pool } = fakePool([[/AS oldest_minutes/, [{ pending: 0, running: 0, stuck: 0, oldest_minutes: null }]]])
    expect((await loadInfra(pool)).queue.oldest_minutes).toBeNull()
  })
})

describe('loadActivity and loadTopStores', () => {
  it('normalises the activity feed', async () => {
    const { pool, calls } = fakePool([[/'signup' AS kind/, [
      { kind: 'topup', at: new Date('2026-11-20T10:00:00Z'), tenant_id: 't1', name: 'Halo', amount: '500.004', detail: null },
      { kind: 'signup', at: '2026-11-19T10:00:00Z', tenant_id: 't2', name: 'Mint', amount: null, detail: 'Growth' },
    ]]])
    const rows = await loadActivity(pool, 5)
    expect(calls[0].params).toEqual([5])
    expect(rows).toEqual([
      { kind: 'topup', at: '2026-11-20T10:00:00.000Z', tenant_id: 't1', name: 'Halo', amount: 500, detail: null },
      { kind: 'signup', at: '2026-11-19T10:00:00.000Z', tenant_id: 't2', name: 'Mint', amount: null, detail: 'Growth' },
    ])
  })

  it('lists a site design paid for before its store exists under its owner', async () => {
    const { pool, calls } = fakePool([[/'signup' AS kind/, [
      { kind: 'design', at: '2026-11-21T10:00:00Z', tenant_id: null, name: 'Halo owner', amount: '1000', detail: null },
    ]]])
    const rows = await loadActivity(pool, 5)
    expect(calls[0].sql).toContain('LEFT JOIN owners o ON o.id = d.owner_id')
    expect(rows).toEqual([{ kind: 'design', at: '2026-11-21T10:00:00.000Z', tenant_id: null, name: 'Halo owner', amount: 1000, detail: null }])
  })

  it('ranks stores by revenue and by usage', async () => {
    const { pool, calls } = fakePool([
      [/WITH r AS/, [{ id: 't1', name: 'Halo', plan: 'growth', cur: 900, prev: 300 }]],
      [/x ORDER BY x\.messages/, [{ id: 't2', name: 'Mint', messages: 7, ai: 3, prev: 5 }]],
    ])
    const t = await loadTopStores(pool, period, 3)
    expect(calls[0].params).toEqual([period.from, period.to, ...prevPeriod, 3])
    expect(t.by_revenue).toEqual([{ id: 't1', name: 'Halo', plan: 'growth', cur: 900, prev: 300, delta: 2 }])
    expect(t.by_usage).toEqual([{ id: 't2', name: 'Mint', messages: 7, ai: 3, total: 10, prev: 5, delta: 1 }])
  })
})
