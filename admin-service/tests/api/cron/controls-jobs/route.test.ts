import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn(), resolveRequestTenant: vi.fn() }))
vi.mock('@admin/app/api/(admin)/admin/controls/jobs', () => ({ runTick: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/controls-jobs/route'
import { runTick } from '@admin/app/api/(admin)/admin/controls/jobs'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/controls-jobs', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/controls-jobs', () => {
  it('401 without the cron secret and runs nothing', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(runTick).not.toHaveBeenCalled()
  })

  it('works the waiting job for under a minute and answers what the tick did', async () => {
    vi.mocked(runTick).mockResolvedValue({ job: 'j1', state: 'paused' })
    const res = await run(OK)
    expect(await res.json()).toEqual({ job: 'j1', state: 'paused' })
    expect(runTick).toHaveBeenCalledWith(50_000)
  })

  it('answers an idle tick when no job waits', async () => {
    vi.mocked(runTick).mockResolvedValue({ job: null })
    expect(await (await run(OK)).json()).toEqual({ job: null })
  })

  it('500 with the reason when the tick fails', async () => {
    vi.mocked(runTick).mockRejectedValue(new Error('db down'))
    const res = await run(OK)
    expect(res.status).toBe(500)
    expect((await res.json()).error).toContain('db down')
  })
})
