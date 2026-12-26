import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/enquiries/sync', () => ({ syncEnquiries: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/enquiries-sync/route'
import { syncEnquiries } from '@/lib/enquiries/sync'
import { CRON_JOBS, cronSchedule } from '@/lib/shared/cron-jobs'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/enquiries-sync', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/enquiries-sync', () => {
  it('runs for the scheduler only', async () => {
    expect((await run()).status).toBe(401)
    expect((await run('Bearer wrong')).status).toBe(401)
    expect(syncEnquiries).not.toHaveBeenCalled()
  })

  it('answers what each source brought, in counts', async () => {
    vi.mocked(syncEnquiries).mockResolvedValue({ sources: { indiamart: { state: 'read', read: 2, added: 1 } }, matched: 1 })
    expect(await (await run('Bearer test-cron-secret')).json()).toEqual({ sources: { indiamart: { state: 'read', read: 2, added: 1 } }, matched: 1 })
  })

  it('is asked for every five minutes, for stores whose plan has enquiries', () => {
    const job = CRON_JOBS.find(j => j.id === 'enquiries_sync')!
    expect(cronSchedule(job)).toBe('*/5 * * * *')
    expect(job.tenantScope).toBe('enquiries:read')
  })
})
