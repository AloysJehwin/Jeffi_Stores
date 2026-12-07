import { describe, it, expect, vi } from 'vitest'

const m = vi.hoisted(() => ({
  pool: { tag: 'pool' },
  loadStores: vi.fn(async () => 'stores'),
  loadRevenue: vi.fn(async () => 'revenue'),
  loadUsage: vi.fn(async () => 'usage'),
  loadTopStores: vi.fn(async () => 'top'),
  loadAttention: vi.fn(async () => 'attention'),
  loadInfra: vi.fn(async () => 'infra'),
  loadActivity: vi.fn(async () => 'activity'),
}))
// React.cache ships only in the react-server build; the test runner loads the client one.
vi.mock('react', async orig => ({ ...((await orig()) as object), cache: <T>(fn: T) => fn }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => m.pool }))
vi.mock('@controller/lib/overviews/controller-home', () => m)

import { getActivity, getAttention, getInfra, getRevenue, getStores, getTopStores, getUsage } from '@controller/app/(controller)/controller/_components/overview/data'

describe('overview data loaders', () => {
  it('period loaders run on the control-plane pool with the range', async () => {
    expect(await getStores('2026-11-01', '2026-11-07')).toBe('stores')
    expect(await getRevenue('a', 'b')).toBe('revenue')
    expect(await getUsage('a', 'b')).toBe('usage')
    expect(await getTopStores('a', 'b')).toBe('top')
    expect(m.loadStores).toHaveBeenCalledWith(m.pool, { from: '2026-11-01', to: '2026-11-07' })
    expect(m.loadRevenue).toHaveBeenCalledWith(m.pool, { from: 'a', to: 'b' })
    expect(m.loadUsage).toHaveBeenCalledWith(m.pool, { from: 'a', to: 'b' })
    expect(m.loadTopStores).toHaveBeenCalledWith(m.pool, { from: 'a', to: 'b' })
    expect(await getActivity('a', 'b')).toBe('activity')
    expect(m.loadActivity).toHaveBeenCalledWith(m.pool, 12, { from: 'a', to: 'b' })
  })

  it('period-free loaders take only the pool', async () => {
    expect(await getAttention()).toBe('attention')
    expect(await getInfra()).toBe('infra')
    expect(m.loadAttention).toHaveBeenCalledWith(m.pool)
    expect(m.loadInfra).toHaveBeenCalledWith(m.pool)
  })
})
