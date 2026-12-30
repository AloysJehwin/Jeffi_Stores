import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/purchasing/po-shipment-tracking', () => ({ runPoShipments: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/po-shipments/route'
import { runPoShipments } from '@/lib/purchasing/po-shipment-tracking'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/po-shipments', { headers: auth ? { authorization: auth } : {} }))
const OK = 'Bearer test-cron-secret'

beforeEach(() => {
  vi.resetAllMocks()
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('GET /api/cron/po-shipments', () => {
  it('401s without the cron secret and does nothing', async () => {
    expect((await run()).status).toBe(401)
    expect(runPoShipments).not.toHaveBeenCalled()
  })

  it('runs and reports the counts', async () => {
    vi.mocked(runPoShipments).mockResolvedValue({ late: 1, registered: 2, failed: 0 })
    expect(await (await run(OK)).json()).toEqual({ ok: true, late: 1, registered: 2, failed: 0 })
  })

  it('500s when the job throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(runPoShipments).mockRejectedValue(new Error('down'))
    expect((await run(OK)).status).toBe(500)
  })
})
