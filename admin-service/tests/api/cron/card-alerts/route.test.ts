import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/dashboards/alerts', () => ({ checkCardAlerts: vi.fn() }))

import { GET } from '@admin/app/api/(internal)/cron/card-alerts/route'
import { checkCardAlerts } from '@/lib/dashboards/alerts'

const run = (auth?: string) => GET(new NextRequest('http://localhost/api/cron/card-alerts', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  process.env.CRON_SECRET = 'test-cron-secret'
})

describe('/api/cron/card-alerts', () => {
  it('runs only for the scheduler', async () => {
    expect((await run()).status).toBe(401)
    expect(checkCardAlerts).not.toHaveBeenCalled()
  })

  it('checks the cards with words for the messages', async () => {
    vi.mocked(checkCardAlerts).mockResolvedValue({ checked: 2, sent: 1 })
    const res = await run('Bearer test-cron-secret')
    expect(await res.json()).toEqual({ ok: true, checked: 2, sent: 1 })
    const words = vi.mocked(checkCardAlerts).mock.calls[0][0]
    expect(words.title('lt', 'Orders', '10')).toContain('Orders')
    expect(words.title('lt', 'Orders', '10')).toContain('10')
    expect(words.title('gt', 'Orders', '10')).not.toBe(words.title('lt', 'Orders', '10'))
    expect(words.message('4', '2026-12-01', '2026-12-28')).toContain('4')
    expect(words.name({ id: 'w', type: 'tile', w: 1, h: 1, series: [{ measure: 'orders.placed', label: 'Placed' }] })).toBe('Placed')
  })

  it('answers 500 when the check fails', async () => {
    vi.mocked(checkCardAlerts).mockRejectedValue(new Error('down'))
    expect((await run('Bearer test-cron-secret')).status).toBe(500)
  })
})
