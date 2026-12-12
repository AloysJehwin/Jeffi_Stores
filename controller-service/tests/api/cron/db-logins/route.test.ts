import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ unexpectedDbLogins: vi.fn(), loginReportBody: vi.fn(() => 'body') }))
const alerts = vi.hoisted(() => ({ sendPlatformAlert: vi.fn() }))
vi.mock('@controller/lib/infrastructure/db-logins', () => lib)
vi.mock('@controller/lib/provisioning/alerts', () => alerts)

import { GET } from '@controller/app/api/(internal)/cron/db-logins/route'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/db-logins', { method: 'GET', headers: auth ? { authorization: auth } : {} }))
const session = (usename: string) => ({ usename, client: '10.42.0.9', application: 'psql', started: new Date('2026-12-11T10:02:00Z') })

describe('GET /api/cron/db-logins', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('rejects a missing or wrong secret', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(lib.unexpectedDbLogins).not.toHaveBeenCalled()
  })

  it('stays quiet when every login is expected', async () => {
    lib.unexpectedDbLogins.mockResolvedValue({ sessions: [], roles: [] })
    const res = await call()
    expect(await res.json()).toEqual({ sessions: 0, roles: 0, alerted: false })
    expect(lib.unexpectedDbLogins).toHaveBeenCalledWith(360)
    expect(alerts.sendPlatformAlert).not.toHaveBeenCalled()
  })

  it('mails the admin about unexpected sessions, naming the logins', async () => {
    lib.unexpectedDbLogins.mockResolvedValue({ sessions: [session('jeffiadmin'), session('jeffiadmin'), session('mallory')], roles: [] })
    const res = await call()
    expect(await res.json()).toEqual({ sessions: 3, roles: 0, alerted: true })
    expect(alerts.sendPlatformAlert).toHaveBeenCalledWith('Unexpected login to the platform database: jeffiadmin, mallory', 'body', { kind: 'db_access_alert', chrome: 'dbAccess' })
  })

  it('mails about unexpected roles when no session is open', async () => {
    lib.unexpectedDbLogins.mockResolvedValue({ sessions: [], roles: ['backdoor'] })
    await call()
    expect(alerts.sendPlatformAlert.mock.calls[0][0]).toBe('Unexpected login to the platform database: backdoor')
  })
})
