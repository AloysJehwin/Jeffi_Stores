import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ runOnboardingReminders: vi.fn() }))
vi.mock('@controller/lib/onboarding-reminders/run', () => lib)

import { POST } from '@controller/app/api/(internal)/cron/onboarding-reminders/route'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  POST(new NextRequest('http://localhost/api/cron/onboarding-reminders', { method: 'POST', headers: auth ? { authorization: auth } : {} }))

describe('POST /api/cron/onboarding-reminders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a missing or wrong secret', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(lib.runOnboardingReminders).not.toHaveBeenCalled()
  })

  it('runs the job and reports it', async () => {
    lib.runOnboardingReminders.mockResolvedValue({ window: true, candidates: 3, sent: 2, failed: 0 })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ window: true, candidates: 3, sent: 2, failed: 0 })
  })

  it('answers 500 when a send failed', async () => {
    lib.runOnboardingReminders.mockResolvedValue({ window: true, candidates: 1, sent: 0, failed: 1 })
    expect((await call()).status).toBe(500)
  })
})
