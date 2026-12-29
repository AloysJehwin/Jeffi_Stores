import '../../../../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const m = vi.hoisted(() => ({ skip: vi.fn(), run: vi.fn() }))
vi.mock('@/lib/marketplace/sync', async importOriginal => ({ ...(await importOriginal<object>()), marketplaceSyncSkip: m.skip, runMarketplaceSync: m.run }))

import { GET } from '@admin/app/api/(internal)/cron/marketplace-sync/[channel]/route'
import { CRON_JOBS } from '@/lib/shared/cron-jobs'

const OK = 'Bearer test-cron-secret'
const run = (channel: string, auth: string | null = OK) =>
  GET(new NextRequest(`http://localhost/api/cron/marketplace-sync/${channel}`, { headers: auth ? { authorization: auth } : {} }), { params: Promise.resolve({ channel }) })

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
  m.skip.mockResolvedValue(null)
  m.run.mockResolvedValue({ status: 'ok', counts: { events: 2 } })
})

describe('GET /api/cron/marketplace-sync/[channel]', () => {
  it("runs the sync of a channel of the description, the job's own path", async () => {
    expect(CRON_JOBS.find(j => j.id === 'demo_sync')?.path).toBe('/api/cron/marketplace-sync/demo')
    const res = await run('demo')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', counts: { events: 2 } })
    expect(m.run).toHaveBeenCalledWith('demo')
    expect((await run('demo_in')).status).toBe(200)
    expect(m.run).toHaveBeenLastCalledWith('demo_in')
  })

  it('skips a store without the connection', async () => {
    m.skip.mockResolvedValue('not_connected')
    expect(await (await run('demo')).json()).toEqual({ skipped: 'not_connected' })
    expect(m.run).not.toHaveBeenCalled()
  })

  it('401 without the secret, 404 for a channel with a job of its own or none', async () => {
    expect((await run('demo', null)).status).toBe(401)
    expect((await run('nope', 'Bearer wrong')).status).toBe(401)
    for (const ch of ['flipkart', 'amazon', 'nope']) expect((await run(ch)).status).toBe(404)
    expect(m.run).not.toHaveBeenCalled()
  })
})
