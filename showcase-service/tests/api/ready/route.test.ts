import { describe, it, expect, vi, beforeEach } from 'vitest'

const query = vi.hoisted(() => vi.fn())
const redis = vi.hoisted(() => ({ ping: vi.fn() }))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query }) }))
vi.mock('@/lib/shared/redis', () => ({ default: redis }))

import { GET } from '@showcase/app/api/ready/route'
import { resetProbes } from '@jeffi/tenancy/src/probes'

describe('GET /api/ready (showcase)', () => {
  beforeEach(() => {
    resetProbes()
    query.mockResolvedValue({ rows: [] })
    redis.ping.mockResolvedValue('PONG')
  })

  it('is ready when the control plane answers', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ready', checks: { db: 'ok', redis: 'ok' } })
    expect(query).toHaveBeenCalledWith('SELECT 1')
  })

  it('503s when the control plane query fails, naming only the failure code', async () => {
    query.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' }))
    const res = await GET()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ status: 'not_ready', checks: { db: 'fail: ECONNREFUSED', redis: 'ok' } })
  })

  it('stays ready when only redis fails', async () => {
    redis.ping.mockRejectedValue(new Error('gone'))
    const res = await GET()
    expect(res.status).toBe(200)
    expect((await res.json()).checks.redis).toBe('degraded: error')
  })

  it('503s on a timeout', async () => {
    vi.useFakeTimers()
    try {
      query.mockReturnValue(new Promise(() => {}))
      const p = GET()
      await vi.advanceTimersByTimeAsync(1001)
      const res = await p
      expect(res.status).toBe(503)
      expect((await res.json()).checks.db).toBe('fail: timeout')
    } finally {
      vi.useRealTimers()
    }
  })
})
