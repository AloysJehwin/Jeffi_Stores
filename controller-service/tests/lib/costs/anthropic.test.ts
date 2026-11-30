import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

const { list, ctor } = vi.hoisted(() => ({ list: vi.fn(), ctor: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { organization: { analytics: { cost: { list } } } }
    constructor(opts: unknown) { ctor(opts) }
  },
}))

import { anthropicFetcher } from '@controller/lib/costs/anthropic'

const item = (day: string, amount: string, model: string | null, ws: string | null = 'wrkspc_1', currency = 'USD') => ({
  starting_at: `${day}T00:00:00Z`,
  ending_at: `${day}T00:00:00Z`,
  group: { model, workspace_id: ws },
  cost: { amount, currency },
})
const pages = (rows: unknown[]) => ({ async *[Symbol.asyncIterator]() { for (const r of rows) yield r } })
const poolWith = (query: ReturnType<typeof vi.fn>) => ({ pool: { query } as unknown as Pool })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-30T12:00:00Z'))
  list.mockReset()
  ctor.mockReset()
  delete process.env.COSTS_ANTHROPIC_ADMIN_KEY
  delete process.env.COSTS_ANTHROPIC_WORKSPACE_IDS
})
afterEach(() => vi.useRealTimers())

describe('anthropicFetcher', () => {
  it('reports the missing admin key, then configured', () => {
    expect(anthropicFetcher.status()).toMatchObject({ configured: false, missing: ['COSTS_ANTHROPIC_ADMIN_KEY'] })
    process.env.COSTS_ANTHROPIC_ADMIN_KEY = 'sk-ant-admin-x'
    expect(anthropicFetcher.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('throws without a key', async () => {
    await expect(anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, poolWith(vi.fn()))).rejects.toThrow(/COSTS_ANTHROPIC_ADMIN_KEY/)
  })

  describe('with a key', () => {
    beforeEach(() => { process.env.COSTS_ANTHROPIC_ADMIN_KEY = 'sk-ant-admin-x' })

    it('converts cents to dollars, maps rows and skips zero amounts', async () => {
      list.mockReturnValue(pages([item('2026-11-02', '41280.000000', 'claude-opus-5-5'), item('2026-11-03', '0.000000', 'claude-opus-5-5'), item('2026-11-03', '150', null, null)]))
      const rows = await anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-05' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))
      expect(ctor).toHaveBeenCalledWith({ apiKey: 'sk-ant-admin-x' })
      expect(rows).toEqual([
        { provider: 'anthropic', service: 'claude-opus-5-5', category: 'ai', day: '2026-11-02', amount: 412.8, currency: 'USD', ref: 'wrkspc_1' },
        { provider: 'anthropic', service: 'other', category: 'ai', day: '2026-11-03', amount: 1.5, currency: 'USD', ref: '' },
      ])
      expect(list).toHaveBeenCalledWith({
        starting_at: '2026-11-01T00:00:00Z',
        ending_at: '2026-11-06T00:00:00Z',
        time_bucket_width: '1d',
        group_by: ['model', 'workspace_id'],
        limit: 1000,
      })
    })

    it('filters to workspaces from the env first', async () => {
      process.env.COSTS_ANTHROPIC_WORKSPACE_IDS = ' wrkspc_a, wrkspc_b ,'
      const query = vi.fn()
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-01' }, poolWith(query))
      expect(query).not.toHaveBeenCalled()
      expect(list.mock.calls[0][0].workspace_ids).toEqual(['wrkspc_a', 'wrkspc_b'])
    })

    it('falls back to the provisioned workspaces in the DB', async () => {
      const query = vi.fn().mockResolvedValue({ rows: [{ workspace_id: 'wrkspc_db1' }, { workspace_id: 'wrkspc_db2' }] })
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-01' }, poolWith(query))
      expect(query.mock.calls[0][0]).toMatch(/ai_provider_identities/)
      expect(list.mock.calls[0][0].workspace_ids).toEqual(['wrkspc_db1', 'wrkspc_db2'])
    })

    it('sends no workspace filter when the DB has none or the query fails', async () => {
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-01' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))
      await anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-01' }, poolWith(vi.fn().mockRejectedValue(new Error('no table'))))
      expect(list.mock.calls[0][0]).not.toHaveProperty('workspace_ids')
      expect(list.mock.calls[1][0]).not.toHaveProperty('workspace_ids')
    })

    it('splits a long range into 31-day requests', async () => {
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2026-10-01', to: '2026-11-30' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))
      expect(list).toHaveBeenCalledTimes(2)
      expect(list.mock.calls[0][0]).toMatchObject({ starting_at: '2026-10-01T00:00:00Z', ending_at: '2026-11-01T00:00:00Z' })
      expect(list.mock.calls[1][0]).toMatchObject({ starting_at: '2026-11-01T00:00:00Z', ending_at: '2026-12-01T00:00:00Z' })
    })

    it('clamps the start to 2026-01-01', async () => {
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2025-06-01', to: '2026-01-10' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))
      expect(list.mock.calls[0][0].starting_at).toBe('2026-01-01T00:00:00Z')
    })

    it('clamps the start to the last 364 days', async () => {
      vi.setSystemTime(new Date('2027-06-15T12:00:00Z'))
      list.mockReturnValue(pages([]))
      await anthropicFetcher.fetch({ from: '2026-01-01', to: '2026-06-20' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))
      expect(list.mock.calls[0][0].starting_at).toBe('2026-06-16T00:00:00Z')
    })

    it('returns nothing when the whole range is before the floor', async () => {
      expect(await anthropicFetcher.fetch({ from: '2025-01-01', to: '2025-12-31' }, poolWith(vi.fn()))).toEqual([])
      expect(list).not.toHaveBeenCalled()
    })

    it('propagates an API error', async () => {
      list.mockImplementation(() => ({ async *[Symbol.asyncIterator]() { throw new Error('403 forbidden') } }))
      await expect(anthropicFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, poolWith(vi.fn().mockResolvedValue({ rows: [] })))).rejects.toThrow('403 forbidden')
    })
  })
})
