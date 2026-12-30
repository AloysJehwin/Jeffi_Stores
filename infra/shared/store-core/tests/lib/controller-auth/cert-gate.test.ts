import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({
  own: [] as { serial: string; user_id: string; live: boolean }[],
  admin: [] as { serial: string; email: string; live: boolean }[],
  retired: [] as any[][],
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (_sql: string, p: any[]) => {
    h.retired.push(p)
    return { rowCount: 0, rows: [] }
  }),
  queryOne: vi.fn(async (sql: string, p: any[]) => {
    if (sql.includes('FROM controller_certificates')) {
      const r = h.own.find(c => c.serial === p[0] && c.user_id === p[1] && c.live)
      return r ? { id: 'c1' } : null
    }
    // Admin side stores the full 16-byte serial; SQL strips leading zeros before comparing.
    const r = h.admin.find(c => c.serial.toLowerCase().replace(/^0+/, '') === p[0] && c.email === p[1] && c.live)
    return r ? { id: 'ac1' } : null
  }),
}))
// Same rule as the real normaliseCertSerial (that module pulls in the whole admin stack).
vi.mock('@/lib/auth/admin-principal', () => ({
  normaliseCertSerial: (raw: string | null | undefined) => {
    const s = (raw || '').trim()
    return s && /^[0-9a-fA-F]+$/.test(s) ? s.toLowerCase().replace(/^0+/, '') || '0' : null
  },
}))

import { controllerCertGate } from '@/lib/controller-auth/cert-gate'

const me = { id: 'u1', email: 'Dev@Jeffi.test' }

beforeEach(() => {
  h.own.length = 0
  h.admin.length = 0
  h.retired.length = 0
  vi.stubEnv('NODE_ENV', 'production')
})
afterEach(() => vi.unstubAllEnvs())

describe('controllerCertGate', () => {
  it('passes everything outside production, with the serial normalised', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    expect(await controllerCertGate(me, { cn: '', serial: '' })).toEqual({ ok: true, cn: null, serial: null })
    expect(await controllerCertGate(me, { cn: 'x', serial: '00AB' })).toEqual({ ok: true, cn: 'x', serial: 'ab' })
  })

  it('refuses a missing serial, even with a CN or the legacy Admin User CN', async () => {
    expect(await controllerCertGate(me, { cn: '', serial: '' })).toMatchObject({ ok: false, status: 403 })
    expect(await controllerCertGate(me, { cn: 'dev@jeffi.test', serial: '' })).toMatchObject({ ok: false, status: 403 })
    expect(await controllerCertGate(me, { cn: 'Admin User', serial: '' })).toMatchObject({ ok: false, status: 403 })
  })

  it('accepts the member’s own live controller certificate, retiring older ones', async () => {
    h.own.push({ serial: 'abc123', user_id: 'u1', live: true })
    expect(await controllerCertGate(me, { cn: 'dev@jeffi.test', serial: 'ABC123' })).toEqual({ ok: true, cn: 'dev@jeffi.test', serial: 'abc123' })
    expect(h.retired).toEqual([['u1', 'abc123']])
  })

  it('still signs in when retiring older certificates fails', async () => {
    const { query } = await import('@/lib/shared/db')
    vi.mocked(query).mockRejectedValueOnce(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.own.push({ serial: 'abc123', user_id: 'u1', live: true })
    expect(await controllerCertGate(me, { cn: 'x', serial: 'abc123' })).toMatchObject({ ok: true })
    warn.mockRestore()
  })

  it('refuses a revoked or expired certificate (the query only matches live rows)', async () => {
    h.own.push({ serial: 'abc123', user_id: 'u1', live: false })
    expect(await controllerCertGate(me, { cn: 'x', serial: 'abc123' })).toEqual({ ok: false, status: 403, error: 'This certificate isn’t registered to your account.' })
  })

  it('refuses another member’s certificate', async () => {
    h.own.push({ serial: 'abc123', user_id: 'u2', live: true })
    expect(await controllerCertGate(me, { cn: 'x', serial: 'abc123' })).toMatchObject({ ok: false, status: 403, error: 'This certificate isn’t registered to your account.' })
  })

  it('accepts an admin certificate of the same email, case-insensitively', async () => {
    h.admin.push({ serial: 'ff00ff', email: 'dev@jeffi.test', live: true })
    expect(await controllerCertGate(me, { cn: 'Founder', serial: 'ff00ff' })).toMatchObject({ ok: true, serial: 'ff00ff' })
  })

  it('refuses an admin certificate of a different email', async () => {
    h.admin.push({ serial: 'ff00ff', email: 'other@jeffi.test', live: true })
    expect(await controllerCertGate(me, { cn: 'Other', serial: 'ff00ff' })).toMatchObject({ ok: false, status: 403 })
  })

  it('matches a serial with a leading 00 byte that the proxy prints without it', async () => {
    h.admin.push({ serial: '00a1b2c3', email: 'dev@jeffi.test', live: true })
    expect(await controllerCertGate(me, { cn: 'x', serial: 'a1b2c3' })).toMatchObject({ ok: true, serial: 'a1b2c3' })
    h.own.push({ serial: 'beef', user_id: 'u1', live: true })
    expect(await controllerCertGate(me, { cn: 'x', serial: '00BEEF' })).toMatchObject({ ok: true, serial: 'beef' })
  })

  it('refuses a serial that is not hex', async () => {
    expect(await controllerCertGate(me, { cn: 'x', serial: 'zz-top' })).toMatchObject({ ok: false, status: 403 })
  })
})
