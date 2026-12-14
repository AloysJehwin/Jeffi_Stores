import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn(), resolveRequestTenant: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))
vi.mock('@/lib/amazon/client', () => ({ amazonConfigured: vi.fn() }))
vi.mock('@/lib/gtin-sync/runs', () => ({ runTick: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/gtin-sync/route'
import { amazonConfigured } from '@/lib/amazon/client'
import { runTick } from '@/lib/gtin-sync/runs'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/gtin-sync', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
  vi.mocked(amazonConfigured).mockResolvedValue(true)
})

describe('GET /api/cron/gtin-sync', () => {
  it('401 without the cron secret and runs nothing', async () => {
    expect((await run()).status).toBe(401)
    expect(runTick).not.toHaveBeenCalled()
  })

  it('skips as not_connected without an Amazon connection', async () => {
    vi.mocked(amazonConfigured).mockResolvedValue(false)
    expect(await (await run(OK)).json()).toEqual({ skipped: 'not_connected' })
    expect(runTick).not.toHaveBeenCalled()
  })

  it('answers what the tick did, or idle when there is no run', async () => {
    vi.mocked(runTick).mockResolvedValue({ skipped: 'idle' })
    expect(await (await run(OK)).json()).toEqual({ skipped: 'idle' })
    vi.mocked(runTick).mockResolvedValue({ runId: 'r1', processed: 100, done: false })
    expect(await (await run(OK)).json()).toEqual({ runId: 'r1', processed: 100, done: false })
  })
})
