import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ sendMeetingReminders: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => lib)

import { POST } from '@controller/app/api/(internal)/internal/team-hub/reminders/route'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  POST(new NextRequest('http://localhost/api/internal/team-hub/reminders', { method: 'POST', headers: auth ? { authorization: auth } : {} }))

describe('POST /api/internal/team-hub/reminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a wrong or missing secret', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(lib.sendMeetingReminders).not.toHaveBeenCalled()
  })

  it('sends the controller meeting reminders', async () => {
    lib.sendMeetingReminders.mockResolvedValue({ meetings: 2, sent: 5 })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, meetings: 2, sent: 5 })
  })
})
