import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ runNewStores: vi.fn() }))
vi.mock('@controller/lib/marketing/new-stores/run', () => lib)

import { POST } from '@controller/app/api/(internal)/cron/new-stores/route'
import { CRON_JOBS } from '@/lib/shared/cron-jobs'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  POST(new NextRequest('http://localhost/api/cron/new-stores', { method: 'POST', headers: auth ? { authorization: auth } : {} }))
const ran = (failed: number) => ({ products: { looked: 2, found: 1, failed: 0 }, kept: ['2033-03-08'], mail: { sent: 1, failed } })

describe('POST /api/cron/new-stores', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a missing or wrong secret', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(lib.runNewStores).not.toHaveBeenCalled()
  })

  it('runs and reports, and answers 500 when somebody did not get the mail', async () => {
    lib.runNewStores.mockResolvedValue(ran(0))
    const res = await call()
    expect([res.status, await res.json()]).toEqual([200, ran(0)])
    lib.runNewStores.mockResolvedValue(ran(1))
    expect((await call()).status).toBe(500)
  })

  it('is a platform job of every hour', () => {
    expect(CRON_JOBS.find(j => j.id === 'new_stores')).toMatchObject({ path: '/api/cron/new-stores', method: 'POST', intervalMs: 3_600_000, tenantScope: null })
  })
})
