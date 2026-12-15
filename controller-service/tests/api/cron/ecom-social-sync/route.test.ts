import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const OWNER = 'ecom-owner'
vi.mock('@/lib/channels/route', () => ({
  channelCron: async (_req: unknown, ready: () => Promise<string | null>, run: () => Promise<unknown>) => {
    const skipped = await ready()
    return skipped ? { skipped } : { result: await run() }
  },
}))
vi.mock('@/lib/social/jobs', () => ({ hasSocialAccounts: vi.fn(), syncSocialInbox: vi.fn(), refreshSocialInsights: vi.fn() }))
vi.mock('@/lib/social/owner', () => ({ ECOM_SOCIAL_OWNER: 'ecom-owner' }))

import { GET } from '@controller/app/api/(internal)/cron/ecom-social-sync/route'
import { hasSocialAccounts, refreshSocialInsights, syncSocialInbox } from '@/lib/social/jobs'

const call = () => GET(new NextRequest('http://localhost/api/cron/ecom-social-sync')) as unknown as Promise<any>

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(hasSocialAccounts).mockResolvedValue(true)
})

describe('GET /api/cron/ecom-social-sync', () => {
  it('skips when ecom has no connected account', async () => {
    vi.mocked(hasSocialAccounts).mockResolvedValue(false)
    expect(await call()).toEqual({ skipped: 'not_connected' })
    expect(syncSocialInbox).not.toHaveBeenCalled()
    expect(refreshSocialInsights).not.toHaveBeenCalled()
  })

  it('syncs ecom\'s inbox and insights', async () => {
    vi.mocked(syncSocialInbox).mockResolvedValue({ status: 'success' } as any)
    vi.mocked(refreshSocialInsights).mockResolvedValue({ status: 'success', counts: { items: 4 } } as any)
    expect(await call()).toEqual({ result: { inbox: { status: 'success' }, insights: { status: 'success', counts: { items: 4 } } } })
    expect(syncSocialInbox).toHaveBeenCalledWith(OWNER)
    expect(refreshSocialInsights).toHaveBeenCalledWith(OWNER)
  })
})
