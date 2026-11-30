import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

const mocks = vi.hoisted(() => ({ controlPlanePool: vi.fn(), loadUsdInr: vi.fn(), usdInr: vi.fn(() => 85), sources: { COST_FETCHERS: [] as unknown[] } }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: mocks.controlPlanePool }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: mocks.loadUsdInr }))
vi.mock('@jeffi/pricing', () => ({ usdInr: mocks.usdInr }))
vi.mock('@controller/lib/costs/sources', () => mocks.sources)

import { cleanRows, defaultRange, fxRate, replaceRows, syncCosts } from '@controller/lib/costs/sync'
import type { CostFetcher, CostRow, CostSource } from '@controller/lib/costs/types'

const T1 = '11111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'
const range = { from: '2026-11-01', to: '2026-11-30' }

const row = (over: Partial<CostRow> = {}): CostRow => ({ provider: 'aws', service: 'Amazon EC2', category: 'cloud', day: '2026-11-03', amount: 10, currency: 'USD', ...over })

/** A pool: query answers tenant lookups and records syncs; connect hands out one recording client. */
function fakePool(o: { known?: string[]; failOn?: RegExp; failRecord?: boolean } = {}) {
  const client = {
    query: vi.fn(async (...args: [string, unknown[]?]) => {
      if (o.failOn?.test(args[0])) throw new Error('db down')
      return { rows: [] }
    }),
    release: vi.fn(),
  }
  const query = vi.fn(async (...args: [string, unknown[]?]) => {
    const sql = args[0]
    if (/platform_cost_syncs/.test(sql) && o.failRecord) throw new Error('no table')
    if (/FROM tenants/.test(sql)) return { rows: (o.known ?? []).map(id => ({ id })) }
    return { rows: [] }
  })
  const connect = vi.fn(async () => client)
  return { pool: { query, connect } as unknown as Pool, query, connect, client }
}

const fetcher = (source: CostSource, over: Partial<CostFetcher> = {}): CostFetcher => ({
  source,
  label: source,
  covers: 'bills',
  status: () => ({ configured: true, missing: [], notes: [], setup: [] }),
  fetch: vi.fn(async () => [] as CostRow[]),
  ...over,
})

const recorded = (query: ReturnType<typeof fakePool>['query']) => query.mock.calls.filter(c => /INSERT INTO platform_cost_syncs/.test(String(c[0]))) as unknown as [string, unknown[]][]

describe('defaultRange', () => {
  it('is the 35 UTC days up to yesterday', () => {
    expect(defaultRange(new Date('2026-11-30T15:00:00Z'))).toEqual({ from: '2026-10-26', to: '2026-11-29' })
  })

  it('counts days in UTC and takes a custom span', () => {
    expect(defaultRange(new Date('2026-12-01T00:30:00+05:30'), 7)).toEqual({ from: '2026-11-23', to: '2026-11-29' })
  })

  it('crosses a year', () => {
    expect(defaultRange(new Date('2027-01-02T00:00:00Z'), 5)).toEqual({ from: '2026-12-28', to: '2027-01-01' })
  })
})

describe('fxRate', () => {
  it('is 1 for rupees and the live rate for dollars, any case', () => {
    expect(fxRate('INR', 88)).toBe(1)
    expect(fxRate('inr', 88)).toBe(1)
    expect(fxRate('USD', 88)).toBe(88)
    expect(fxRate('usd', 88.5)).toBe(88.5)
  })

  it('throws for any other currency', () => {
    expect(() => fxRate('eur', 88)).toThrow('Unsupported bill currency EUR')
  })
})

describe('cleanRows', () => {
  it('keeps checked rows, upper-cases currency and nulls stores that do not exist', async () => {
    const { pool, query } = fakePool({ known: [T1] })
    const rows = [
      row({ tenantId: T1, currency: 'usd' }),
      row({ tenantId: T2, amount: -5 }),
      row({ tenantId: 'not-a-uuid' }),
      row({ tenantId: null, day: '2026-11-30' }),
      row(),
    ]
    const out = await cleanRows(pool, rows, range)
    expect(out.dropped).toBe(0)
    expect(out.rows.map(r => [r.tenantId, r.currency, r.amount])).toEqual([
      [T1, 'USD', 10],
      [null, 'USD', -5],
      [null, 'USD', 10],
      [null, 'USD', 10],
      [null, 'USD', 10],
    ])
    expect(query).toHaveBeenCalledTimes(1)
    expect(query.mock.calls[0][1]).toEqual([[T1, T2]])
  })

  it('drops rows with a bad or out-of-range day, a non-finite amount, an unknown category, currency or provider', async () => {
    const { pool, query } = fakePool()
    const bad = [
      row({ day: '2026/11/05' }),
      row({ day: '2026-10-31' }),
      row({ day: '2026-12-01' }),
      row({ amount: Number.NaN }),
      row({ amount: Infinity }),
      row({ category: 'nope' as CostRow['category'] }),
      row({ currency: 'US' }),
      row({ currency: 'USDX' }),
      row({ currency: '12$' }),
      row({ provider: '' }),
    ]
    const out = await cleanRows(pool, [...bad, row()], range)
    expect(out.dropped).toBe(bad.length)
    expect(out.rows).toHaveLength(1)
    expect(query).not.toHaveBeenCalled()
  })

  it('does not look up stores when no row names one', async () => {
    const { pool, query } = fakePool()
    expect((await cleanRows(pool, [], range)).rows).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })
})

describe('replaceRows', () => {
  const rows = [
    row({ tenantId: T1, amount: 1.2345678, ref: 'r1', note: 'n' }) as CostRow & { tenantId: string | null },
    { ...row({ provider: 'x'.repeat(40), service: 's'.repeat(200), category: 'other', day: '2026-11-04', amount: 5, currency: 'INR' }), tenantId: null },
  ]

  it('replaces the days in one transaction and returns the rupee total', async () => {
    const { pool, client } = fakePool()
    const total = await replaceRows(pool, 'aws', range, rows, 80)
    const sql = client.query.mock.calls.map(c => String(c[0]))
    expect(sql[0]).toBe('BEGIN')
    expect(sql[1]).toMatch(/DELETE FROM platform_costs WHERE source = \$1/)
    expect(sql[2]).toMatch(/INSERT INTO platform_costs/)
    expect(sql[3]).toBe('COMMIT')
    expect(sql).toHaveLength(4)
    expect(client.query.mock.calls[1][1]).toEqual(['aws', range.from, range.to])
    expect(client.query.mock.calls[2][1]).toEqual([
      'aws',
      ['aws', 'x'.repeat(32)],
      ['Amazon EC2', 's'.repeat(160)],
      ['cloud', 'other'],
      [T1, null],
      ['2026-11-03', '2026-11-04'],
      [1.234568, 5],
      ['USD', 'INR'],
      [80, 1],
      [98.7654, 5],
      ['r1', ''],
      ['n', null],
    ])
    expect(total).toBe(103.77)
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('still clears the days when the source returned nothing', async () => {
    const { pool, client } = fakePool()
    expect(await replaceRows(pool, 'azure', range, [], 88)).toBe(0)
    expect(client.query.mock.calls.map(c => String(c[0]).split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'COMMIT'])
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('rolls back and rethrows when a statement fails', async () => {
    const { pool, client } = fakePool({ failOn: /INSERT INTO platform_costs/ })
    await expect(replaceRows(pool, 'aws', range, [{ ...rows[1] }], 80)).rejects.toThrow('db down')
    expect(client.query.mock.calls.map(c => String(c[0]).split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'INSERT', 'ROLLBACK'])
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('rethrows the original error when the rollback fails too', async () => {
    const { pool, client } = fakePool({ failOn: /INSERT INTO platform_costs|ROLLBACK/ })
    await expect(replaceRows(pool, 'aws', range, [{ ...rows[1] }], 80)).rejects.toThrow('db down')
    expect(client.release).toHaveBeenCalledTimes(1)
  })

  it('refuses an unsupported currency before it opens a connection', async () => {
    const { pool, connect } = fakePool()
    await expect(replaceRows(pool, 'aws', range, [{ ...rows[1], currency: 'EUR' }], 80)).rejects.toThrow('Unsupported bill currency EUR')
    expect(connect).not.toHaveBeenCalled()
  })
})

describe('syncCosts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.usdInr.mockReturnValue(85)
    mocks.sources.COST_FETCHERS.length = 0
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('skips a source that is not set up, naming what is missing', async () => {
    const { pool, query } = fakePool()
    const off = fetcher('twilio', { status: () => ({ configured: false, missing: ['TWILIO_SID', 'TWILIO_TOKEN'], notes: [], setup: [] }) })
    const bare = fetcher('razorpay', { status: () => ({ configured: false, missing: [], notes: [], setup: [] }) })
    const out = await syncCosts({ pool, range, fetchers: [off, bare], usdInr: 88 })
    expect(out).toEqual([
      { source: 'twilio', ok: false, skipped: 'Not set up: TWILIO_SID, TWILIO_TOKEN', rows: 0, dropped: 0, amount_inr: 0, range },
      { source: 'razorpay', ok: false, skipped: 'Not set up: missing settings', rows: 0, dropped: 0, amount_inr: 0, range },
    ])
    expect(off.fetch).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
  })

  it('skips a source that signs in with the pod identity it does not have here, without recording a failure', async () => {
    const { pool, query } = fakePool()
    const pod = fetcher('azure', { status: () => ({ configured: true, missing: [], notes: [], setup: [], podOnly: true }) })
    const out = await syncCosts({ pool, range, fetchers: [pod], usdInr: 88 })
    expect(out).toEqual([{ source: 'azure', ok: false, skipped: 'Signs in with the controller pod’s identity, so it syncs in production only', rows: 0, dropped: 0, amount_inr: 0, range }])
    expect(pod.fetch).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
  })

  it('fetches, cleans, replaces and records a good run', async () => {
    const { pool, query, client } = fakePool()
    const f = fetcher('aws', { fetch: vi.fn(async () => [row(), row({ day: '2025-01-01' })]) })
    const out = await syncCosts({ pool, range, fetchers: [f], usdInr: 88 })
    expect(out).toEqual([{ source: 'aws', ok: true, rows: 1, dropped: 1, amount_inr: 880, range }])
    expect(f.fetch).toHaveBeenCalledWith(range, { pool })
    expect(client.query.mock.calls.map(c => String(c[0]).split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'INSERT', 'COMMIT'])
    const rec = recorded(query)
    expect(rec).toHaveLength(1)
    expect(rec[0][1]).toEqual(['aws', true, null, 1, range.from, range.to, 880])
  })

  it('records an error and still runs the other sources', async () => {
    const { pool, query, client } = fakePool()
    const broken = fetcher('azure', { fetch: vi.fn(async () => Promise.reject(new Error('boom'))) })
    const fine = fetcher('anthropic', { fetch: vi.fn(async () => [row({ provider: 'anthropic', category: 'ai', currency: 'INR', amount: 7 })]) })
    const out = await syncCosts({ pool, range, fetchers: [broken, fine], usdInr: 88 })
    expect(out[0]).toEqual({ source: 'azure', ok: false, error: 'boom', rows: 0, dropped: 0, amount_inr: 0, range })
    expect(out[1]).toMatchObject({ source: 'anthropic', ok: true, rows: 1, amount_inr: 7 })
    expect(fine.fetch).toHaveBeenCalledTimes(1)
    const rec = recorded(query)
    expect(rec.map(c => c[1])).toEqual([
      ['azure', false, 'boom', 0, range.from, range.to, 0],
      ['anthropic', true, null, 1, range.from, range.to, 7],
    ])
    expect(client.query.mock.calls.map(c => String(c[0]).split(' ')[0])).toEqual(['BEGIN', 'DELETE', 'INSERT', 'COMMIT'])
  })

  it('reports a failed write as the source error', async () => {
    const { pool, query } = fakePool({ failOn: /INSERT INTO platform_costs/ })
    const out = await syncCosts({ pool, range, fetchers: [fetcher('aws', { fetch: vi.fn(async () => [row()]) })], usdInr: 88 })
    expect(out[0]).toMatchObject({ ok: false, error: 'db down', rows: 0 })
    expect(recorded(query)[0][1].slice(0, 3)).toEqual(['aws', false, 'db down'])
  })

  it('cuts a long error and names an empty one', async () => {
    const { pool } = fakePool()
    const long = fetcher('aws', { fetch: vi.fn(async () => Promise.reject(new Error('x'.repeat(600)))) })
    const empty = fetcher('azure', { fetch: vi.fn(async () => Promise.reject(undefined)) })
    const out = await syncCosts({ pool, range, fetchers: [long, empty], usdInr: 88 })
    expect(out[0].error).toHaveLength(500)
    expect(out[1].error).toBe('sync failed')
  })

  it('runs only the sources named', async () => {
    const { pool } = fakePool()
    const aws = fetcher('aws')
    const twilio = fetcher('twilio')
    const out = await syncCosts({ pool, range, fetchers: [aws, twilio], sources: ['twilio'], usdInr: 88 })
    expect(out.map(r => r.source)).toEqual(['twilio'])
    expect(aws.fetch).not.toHaveBeenCalled()
    expect(twilio.fetch).toHaveBeenCalledTimes(1)
  })

  it('logs and carries on when the sync cannot be recorded', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { pool } = fakePool({ failRecord: true })
    const out = await syncCosts({ pool, range, fetchers: [fetcher('aws', { fetch: vi.fn(async () => [row()]) })], usdInr: 88 })
    expect(out[0]).toMatchObject({ ok: true, rows: 1 })
    expect(err).toHaveBeenCalledWith('[costs] could not record the sync', 'aws', expect.any(Error))
  })

  it('defaults the range, the pool and the fetchers, and converts at the live rate', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T10:00:00Z'))
    const { pool, client } = fakePool()
    mocks.controlPlanePool.mockReturnValue(pool)
    mocks.loadUsdInr.mockResolvedValue({ rate: 91 })
    mocks.sources.COST_FETCHERS.push(fetcher('aws', { fetch: vi.fn(async () => [row({ day: '2026-11-03' })]) }))
    const out = await syncCosts()
    expect(out).toEqual([{ source: 'aws', ok: true, rows: 1, dropped: 0, amount_inr: 910, range: { from: '2026-10-26', to: '2026-11-29' } }])
    expect(client.query.mock.calls[2][1]).toEqual(expect.arrayContaining([[91]]))
  })

  it('falls back to the pricing rate when the live rate cannot be loaded', async () => {
    const { pool } = fakePool()
    mocks.loadUsdInr.mockRejectedValue(new Error('offline'))
    const out = await syncCosts({ pool, range, fetchers: [fetcher('aws', { fetch: vi.fn(async () => [row()]) })] })
    expect(out[0]).toMatchObject({ ok: true, amount_inr: 850 })
    expect(mocks.usdInr).toHaveBeenCalled()
  })
})
