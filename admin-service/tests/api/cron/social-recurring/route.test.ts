import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn(), resolveRequestTenant: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))
vi.mock('@/lib/channels/alerts-engine', () => ({ runChannelAlerts: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenantId: vi.fn() }))
vi.mock('@/lib/social/jobs', () => ({ hasSocialAccounts: vi.fn() }))
vi.mock('@/lib/social/recurring', () => ({ runRecurring: vi.fn() }))
vi.mock('@/lib/social/recurring-subjects', () => ({ storeSubject: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/social-recurring/route'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import { hasSocialAccounts } from '@/lib/social/jobs'
import { runRecurring } from '@/lib/social/recurring'
import { storeSubject } from '@/lib/social/recurring-subjects'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/social-recurring', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
  vi.mocked(hasSocialAccounts).mockResolvedValue(true)
  vi.mocked(getCurrentTenantId).mockReturnValue('t1' as any)
})

describe('GET /api/cron/social-recurring', () => {
  it('401 without the cron secret, and runs nothing', async () => {
    expect((await run()).status).toBe(401)
    expect(runRecurring).not.toHaveBeenCalled()
  })

  it('skips as not_connected when no account is connected', async () => {
    vi.mocked(hasSocialAccounts).mockResolvedValue(false)
    expect(await (await run(OK)).json()).toEqual({ skipped: 'not_connected' })
    expect(runRecurring).not.toHaveBeenCalled()
  })

  it('queues the due runs for the current tenant with the store subject resolver', async () => {
    vi.mocked(runRecurring).mockResolvedValue({ queued: 2, skipped: 0, failed: 0 })
    expect(await (await run(OK)).json()).toEqual({ queued: 2, skipped: 0, failed: 0 })
    expect(runRecurring).toHaveBeenCalledWith('t1', { resolveSubject: storeSubject })
  })

  it('500 with the message when the run throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runRecurring).mockRejectedValue(new Error('boom'))
    const res = await run(OK)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'boom' })
  })
})
