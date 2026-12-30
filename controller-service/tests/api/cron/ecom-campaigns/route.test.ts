import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/cron-auth', () => ({ verifyCronRequest: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/engine', () => ({ runDue: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/delivery', () => ({ syncDelivery: vi.fn(async () => 0) }))
vi.mock('@controller/lib/ecom-campaigns/datasets', () => ({ dueSyncs: vi.fn(), syncDataset: vi.fn() }))

import { GET } from '@controller/app/api/(internal)/cron/ecom-campaigns/route'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { runDue } from '@controller/lib/ecom-campaigns/engine'
import { syncDelivery } from '@controller/lib/ecom-campaigns/delivery'
import { dueSyncs, syncDataset } from '@controller/lib/ecom-campaigns/datasets'

const req = () => new NextRequest('http://localhost/api/cron/ecom-campaigns')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(verifyCronRequest).mockReturnValue(true)
  vi.mocked(runDue).mockResolvedValue([] as any)
  vi.mocked(dueSyncs).mockResolvedValue([] as any)
})

describe('cron/ecom-campaigns', () => {
  it('401s an unauthorised caller without running anything', async () => {
    vi.mocked(verifyCronRequest).mockReturnValue(false)
    expect((await GET(req())).status).toBe(401)
    expect(runDue).not.toHaveBeenCalled()
    expect(dueSyncs).not.toHaveBeenCalled()
  })

  it('runs due campaigns then syncs due datasets', async () => {
    vi.mocked(runDue).mockResolvedValue([{ id: 'c1', sent: 3 }] as any)
    vi.mocked(dueSyncs).mockResolvedValue(['d1', 'd2'] as any)
    vi.mocked(syncDataset).mockResolvedValueOnce({ added: 1 } as any).mockResolvedValueOnce({ error: 'sheet gone' } as any)
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ campaigns: [{ id: 'c1', sent: 3 }], synced: [{ id: 'd1', error: null }, { id: 'd2', error: 'sheet gone' }] })
  })

  it('500s with the first error when the campaign run fails, but still syncs', async () => {
    vi.mocked(runDue).mockRejectedValue(new Error('send failed'))
    vi.mocked(dueSyncs).mockResolvedValue(['d1'] as any)
    vi.mocked(syncDataset).mockResolvedValue({} as any)
    const res = await GET(req())
    expect(res.status).toBe(500)
    const j = await res.json()
    expect(j.error).toBe('send failed')
    expect(j.synced).toEqual([{ id: 'd1', error: null }])
  })

  it('takes over delivered and read before the run, and runs without it', async () => {
    vi.mocked(syncDelivery).mockRejectedValueOnce(new Error('no events'))
    const res = await GET(req())
    expect((await res.json()).error).toBe('no events')
    expect(runDue).toHaveBeenCalled()
    await GET(req())
    expect(vi.mocked(syncDelivery).mock.invocationCallOrder[1]).toBeLessThan(vi.mocked(runDue).mock.invocationCallOrder[1])
  })

  it('500s when listing due syncs fails', async () => {
    vi.mocked(dueSyncs).mockRejectedValue(new Error('db'))
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('db')
  })
})
