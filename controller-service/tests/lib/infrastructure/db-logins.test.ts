import { describe, it, expect, vi, beforeEach } from 'vitest'

const pool = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => pool }))

import { isExpectedSession, loginReportBody, unexpectedDbLogins } from '@controller/lib/infrastructure/db-logins'

const at = (iso: string) => new Date(iso)
const s = (usename: string, client: string | null, application: string | null = 'psql', started = at('2026-12-11T10:02:00Z')) => ({ usename, client, application, started })

describe('isExpectedSession', () => {
  it('takes the services login from anywhere', () => {
    expect(isExpectedSession(s('jeffi_app', '10.42.0.53', 'node'))).toBe(true)
  })

  it('takes the owner and the admin only through the port-forward', () => {
    expect(isExpectedSession(s('app_user', '127.0.0.1'))).toBe(true)
    expect(isExpectedSession(s('jeffiadmin', '::1'))).toBe(true)
    expect(isExpectedSession(s('app_user', '10.42.0.53'))).toBe(false)
    expect(isExpectedSession(s('jeffiadmin', null))).toBe(false)
  })

  it('takes pg_dump as the admin only in a backup hour', () => {
    expect(isExpectedSession(s('jeffiadmin', '10.42.0.70', 'pg_dump', at('2026-12-11T08:00:20Z')))).toBe(true)
    expect(isExpectedSession(s('jeffiadmin', '10.42.0.70', 'pg_dumpall', at('2026-12-11T04:59:00Z')))).toBe(true)
    expect(isExpectedSession(s('jeffiadmin', '10.42.0.70', 'pg_dump', at('2026-12-11T09:10:00Z')))).toBe(false)
  })

  it('never takes another login', () => {
    expect(isExpectedSession(s('mallory', '127.0.0.1'))).toBe(false)
  })

  it('on the managed server takes a release by its name from any address, nothing else unnamed', () => {
    expect(isExpectedSession(s('jeffiadmin', '10.224.0.4', 'jeffi-release'), true)).toBe(true)
    expect(isExpectedSession(s('app_user', '10.224.0.4', 'psql'), true)).toBe(false)
    expect(isExpectedSession(s('app_user', '127.0.0.1', 'psql'), true)).toBe(false)
    expect(isExpectedSession(s('azuresu', '10.224.0.4', null), true)).toBe(true)
  })
})

describe('unexpectedDbLogins', () => {
  beforeEach(() => pool.query.mockReset())

  it('returns the unexpected sessions from the window and skips roles off the hour', async () => {
    pool.query.mockResolvedValueOnce({ rows: [s('jeffi_app', '10.42.0.1'), s('app_user', '10.42.0.9')] })
    const r = await unexpectedDbLogins(360, at('2026-12-11T10:17:00Z'))
    expect(pool.query).toHaveBeenCalledTimes(1)
    expect(pool.query.mock.calls[0][1]).toEqual([360])
    expect(r).toEqual({ sessions: [s('app_user', '10.42.0.9')], roles: [], managed: false })
  })

  it('checks roles on the hour', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ rolname: 'backdoor' }] })
    const r = await unexpectedDbLogins(360, at('2026-12-11T10:03:00Z'))
    expect(pool.query.mock.calls[1][1]).toEqual([['jeffi_app', 'app_user', 'jeffiadmin'], ['jeffiadmin']])
    expect(r.roles).toEqual(['backdoor'])
  })

  it('on the managed server lists Microsoft roles as expected and azuresu as the only superuser', async () => {
    pool.query.mockResolvedValueOnce({ rows: [s('replication', '10.224.0.9'), s('jeffiadmin', '10.224.0.4')] }).mockResolvedValueOnce({ rows: [] })
    const r = await unexpectedDbLogins(360, at('2026-12-11T10:03:00Z'), true)
    expect(pool.query.mock.calls[1][1]).toEqual([['jeffi_app', 'app_user', 'jeffiadmin', 'azuresu', 'replication'], ['azuresu']])
    expect(r).toEqual({ sessions: [s('jeffiadmin', '10.224.0.4')], roles: [], managed: true })
  })
})

describe('loginReportBody', () => {
  it('lists each session and the roles', () => {
    const body = loginReportBody({ sessions: [s('app_user', null, '')], roles: ['backdoor'] })
    expect(body).toContain('app_user from the pod socket (no application name) at 2026-12-11T10:02:00.000Z')
    expect(body).toContain('Login or superuser roles outside the expected set: backdoor')
  })
})
