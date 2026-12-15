import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const OWNER = 'ecom-owner'
vi.mock('@/lib/channels/route', () => ({
  channelCron: async (_req: unknown, ready: () => Promise<string | null>, run: () => Promise<unknown>) => {
    const skipped = await ready()
    return skipped ? { skipped } : { result: await run() }
  },
}))
vi.mock('@/lib/social/jobs', () => ({ hasSocialAccounts: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ ECOM_SOCIAL_OWNER: 'ecom-owner' }))
vi.mock('@/lib/social/recurring', () => ({ runRecurring: vi.fn() }))
const lib = vi.hoisted(() => ({ ecomServices: vi.fn(), ecomSubject: vi.fn() }))
vi.mock('@controller/lib/social/ecom-services', () => lib)

import { GET } from '@controller/app/api/(internal)/cron/ecom-social-recurring/route'
import { hasSocialAccounts } from '@/lib/social/jobs'
import { runRecurring } from '@/lib/social/recurring'

const call = () => GET(new NextRequest('http://localhost/api/cron/ecom-social-recurring')) as unknown as Promise<any>

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(hasSocialAccounts).mockResolvedValue(true)
})

describe('GET /api/cron/ecom-social-recurring', () => {
  it('skips when ecom has no connected account', async () => {
    vi.mocked(hasSocialAccounts).mockResolvedValue(false)
    expect(await call()).toEqual({ skipped: 'not_connected' })
    expect(hasSocialAccounts).toHaveBeenCalledWith(OWNER)
    expect(runRecurring).not.toHaveBeenCalled()
  })

  it('runs ecom\'s recurring posts with a resolver built from its services', async () => {
    const services = [{ id: 'plan:pro' }]
    const resolveSubject = vi.fn()
    lib.ecomServices.mockResolvedValue(services)
    lib.ecomSubject.mockReturnValue(resolveSubject)
    vi.mocked(runRecurring).mockResolvedValue({ queued: 1, skipped: 0, failed: 0 })
    expect(await call()).toEqual({ result: { queued: 1, skipped: 0, failed: 0 } })
    expect(lib.ecomSubject).toHaveBeenCalledWith(services)
    expect(runRecurring).toHaveBeenCalledWith(OWNER, { resolveSubject })
  })
})
