import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import type { CostFetcher, CostSource } from '@controller/lib/costs/types'

const mocks = vi.hoisted(() => {
  const make = (source: string, configured: boolean) => ({
    source,
    label: `${source} label`,
    covers: `${source} covers`,
    status: () => ({ configured, missing: configured ? [] : [`${source.toUpperCase()}_KEY`], notes: [`${source} note`], setup: configured ? [] : [`set up ${source}`] }),
    fetch: async () => [],
  })
  return {
    awsFetcher: make('aws', true),
    azureFetcher: make('azure', false),
    gcpFetcher: make('gcp', true),
    anthropicFetcher: make('anthropic', true),
    twilioFetcher: make('twilio', false),
    razorpayFetcher: make('razorpay', true),
    syncRows: vi.fn(),
    callsToday: vi.fn(),
    awsDailyCallLimit: vi.fn(() => 10),
  }
})
vi.mock('@controller/lib/costs/aws', () => ({ awsFetcher: mocks.awsFetcher }))
vi.mock('@controller/lib/costs/azure', () => ({ azureFetcher: mocks.azureFetcher }))
vi.mock('@controller/lib/costs/gcp', () => ({ gcpFetcher: mocks.gcpFetcher }))
vi.mock('@controller/lib/costs/anthropic', () => ({ anthropicFetcher: mocks.anthropicFetcher }))
vi.mock('@controller/lib/costs/twilio', () => ({ twilioFetcher: mocks.twilioFetcher }))
vi.mock('@controller/lib/costs/razorpay', () => ({ razorpayFetcher: mocks.razorpayFetcher }))
vi.mock('@controller/lib/costs/budget', () => ({ callsToday: mocks.callsToday, awsDailyCallLimit: mocks.awsDailyCallLimit }))
vi.mock('@controller/lib/costs/manual', () => ({ syncRows: mocks.syncRows }))

import { COST_FETCHERS, billSources, fetcherFor } from '@controller/lib/costs/sources'

const pool = { query: vi.fn() } as unknown as Pool
const sync = (source: CostSource) => ({ source, last_run_at: '2026-11-29T01:00:00.000Z', last_ok_at: '2026-11-29T01:00:00.000Z', last_error: null, rows: 4, range_from: '2026-10-25', range_to: '2026-11-28', amount_inr: 99 })

beforeEach(() => {
  mocks.syncRows.mockReset()
  mocks.syncRows.mockResolvedValue([])
  mocks.callsToday.mockReset()
  mocks.callsToday.mockResolvedValue(3)
  mocks.awsDailyCallLimit.mockReturnValue(10)
})

describe('COST_FETCHERS and fetcherFor', () => {
  it('lists the six sources in sync order', () => {
    expect(COST_FETCHERS.map(f => f.source)).toEqual(['aws', 'azure', 'gcp', 'anthropic', 'twilio', 'razorpay'])
    expect(COST_FETCHERS[0]).toBe(mocks.awsFetcher)
    expect(COST_FETCHERS[2]).toBe(mocks.gcpFetcher)
    expect(COST_FETCHERS[5]).toBe(mocks.razorpayFetcher)
    expect(fetcherFor('gcp')).toBe(mocks.gcpFetcher)
  })

  it('finds a fetcher by source, null for one that has none', () => {
    expect(fetcherFor('azure')).toBe(mocks.azureFetcher)
    expect(fetcherFor('razorpay')).toBe(mocks.razorpayFetcher)
    expect(fetcherFor('manual')).toBeNull()
    expect(fetcherFor('')).toBeNull()
  })
})

describe('billSources', () => {
  it('merges each source status with its last sync, null where it never ran', async () => {
    mocks.syncRows.mockResolvedValue([sync('aws'), sync('twilio')])
    const out = await billSources(pool)
    expect(mocks.syncRows).toHaveBeenCalledWith(pool)
    expect(out.map(s => s.source)).toEqual(['aws', 'azure', 'gcp', 'anthropic', 'twilio', 'razorpay'])
    expect(out[0]).toEqual({
      source: 'aws',
      label: 'aws label',
      covers: 'aws covers',
      configured: true,
      missing: [],
      notes: ['aws note'],
      setup: [],
      sync: sync('aws'),
      calls: { today: 3, limit: 10 },
    })
    expect(mocks.callsToday).toHaveBeenCalledWith(pool, 'aws')
    for (const s of out.slice(1)) expect(s).not.toHaveProperty('calls')
    expect(out[1]).toMatchObject({ source: 'azure', configured: false, missing: ['AZURE_KEY'], setup: ['set up azure'], sync: null })
    expect(out[4].sync).toEqual(sync('twilio'))
    expect(out[2].sync).toBeNull()
    expect(out[3].sync).toBeNull()
    expect(out[5].sync).toBeNull()
  })

  it('shows no sync for any source when the sync table cannot be read', async () => {
    mocks.syncRows.mockRejectedValue(new Error('no table'))
    const out = await billSources(pool)
    expect(out).toHaveLength(6)
    expect(out.every(s => s.sync === null)).toBe(true)
  })

  it('shows zero calls today when the call counter cannot be read', async () => {
    mocks.callsToday.mockRejectedValue(new Error('no table'))
    const out = await billSources(pool)
    expect(out[0].calls).toEqual({ today: 0, limit: 10 })
  })

  it('takes a list of fetchers', async () => {
    mocks.syncRows.mockResolvedValue([sync('aws')])
    const only: CostFetcher[] = [mocks.twilioFetcher as unknown as CostFetcher]
    const out = await billSources(pool, only)
    expect(out.map(s => s.source)).toEqual(['twilio'])
    expect(out[0].sync).toBeNull()
    expect(out[0]).not.toHaveProperty('calls')
  })
})
