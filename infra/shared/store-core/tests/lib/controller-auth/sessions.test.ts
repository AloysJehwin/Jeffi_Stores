import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)

import { controllerStepUpFresh, createControllerSession, resolveControllerSession, revokeAllControllerSessions, revokeControllerSessionById } from '@/lib/controller-auth/sessions'
import { hashToken } from '@/lib/auth/auth-sessions'

const TOKEN = 'a'.repeat(64)
const now = () => new Date().toISOString()
const row = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  user_id: 'u1',
  methods: ['email_otp', 'passkey'],
  step_up_at: null,
  cert_cn: null,
  user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36',
  accept_lang: 'en',
  ua_platform: 'macos',
  ip_net: '10.0',
  created_at: now(),
  last_seen_at: now(),
  expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  revoked_at: null,
  email: 'dev@jeffi.test',
  name: 'Dev',
  role: 'developer',
  status: 'active',
  access_expires_at: null,
  ...over,
})

beforeEach(() => {
  vi.clearAllMocks()
  db.query.mockResolvedValue({ rowCount: 1, rows: [] })
})

describe('controller sessions', () => {
  it('stores only the hash of the cookie token', async () => {
    db.queryOne.mockResolvedValue({ id: 's1' })
    const s = await createControllerSession({ userId: 'u1', methods: ['email_otp', 'totp'], stepUpMethod: 'totp' })
    expect(s.sid).toMatch(/^[0-9a-f]{64}$/)
    const args = db.queryOne.mock.calls[0][1] as unknown[]
    expect(args[1]).toBe(hashToken(s.sid))
    expect(args).not.toContain(s.sid)
  })

  it('records the certificate serial and returns it with the session', async () => {
    db.queryOne.mockResolvedValueOnce({ id: 's1' })
    await createControllerSession({ userId: 'u1', methods: ['email_otp'], certCN: 'dev@jeffi.test', certSerial: 'ab1' })
    const args = db.queryOne.mock.calls[0][1] as unknown[]
    expect(String(db.queryOne.mock.calls[0][0])).toContain('cert_serial')
    expect(args[11]).toBe('ab1')
    db.queryOne.mockResolvedValue(row({ cert_serial: 'ab1' }))
    expect(await resolveControllerSession(TOKEN)).toMatchObject({ certSerial: 'ab1' })
  })

  it('carries the role’s edited preset, read with the session', async () => {
    db.queryOne.mockResolvedValue(row({ role_scopes: ['overview:read', 'billing:write'] }))
    const s = await resolveControllerSession(TOKEN)
    expect(String(db.queryOne.mock.calls[0][0])).toContain('LEFT JOIN controller_role_scopes')
    expect(s).toMatchObject({ scopes: null, preset: ['overview:read', 'billing:read', 'billing:write'] })
    db.queryOne.mockResolvedValue(row())
    expect(await resolveControllerSession(TOKEN)).toMatchObject({ preset: null })
  })

  it('resolves a live session of an active member', async () => {
    db.queryOne.mockResolvedValue(row())
    const s = await resolveControllerSession(TOKEN)
    expect(s).toMatchObject({ userId: 'u1', role: 'developer', email: 'dev@jeffi.test', methods: ['email_otp', 'passkey'] })
    expect(db.queryOne.mock.calls[0][1]).toEqual([hashToken(TOKEN)])
  })

  it('refuses bad tokens, revoked, expired and idle sessions', async () => {
    expect(await resolveControllerSession('not-a-token')).toBeNull()
    for (const over of [{ revoked_at: now() }, { expires_at: new Date(Date.now() - 1000).toISOString() }, { last_seen_at: new Date(Date.now() - 2 * 3_600_000).toISOString() }]) {
      db.queryOne.mockResolvedValue(row(over))
      expect(await resolveControllerSession(TOKEN)).toBeNull()
    }
  })

  it('ends the session once the member is suspended, removed or past their access date', async () => {
    for (const over of [{ status: 'suspended' }, { status: 'removed' }, { status: 'onboarding' }, { role: 'super_admin' }, { access_expires_at: new Date(Date.now() - 1000).toISOString() }]) {
      db.queryOne.mockResolvedValue(row(over))
      expect(await resolveControllerSession(TOKEN)).toBeNull()
    }
  })

  it('revokes a session replayed from a clearly different device', async () => {
    db.queryOne.mockResolvedValue(row())
    const s = await resolveControllerSession(TOKEN, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1', acceptLanguage: 'fr-FR', uaPlatform: '"iOS"' })
    expect(s).toBeNull()
    expect(db.query.mock.calls.some(c => String(c[0]).includes("revoke_reason = 'binding'"))).toBe(true)
  })

  it('counts a step-up as fresh for 15 minutes', () => {
    expect(controllerStepUpFresh({ stepUpAt: new Date(Date.now() - 60_000).toISOString() })).toBe(true)
    expect(controllerStepUpFresh({ stepUpAt: new Date(Date.now() - 16 * 60_000).toISOString() })).toBe(false)
    expect(controllerStepUpFresh({ stepUpAt: null })).toBe(false)
  })

  it('revokes one own session or all of a member’s sessions', async () => {
    db.queryOne.mockResolvedValue({ id: '11111111-1111-1111-1111-111111111111' })
    expect(await revokeControllerSessionById('u1', '11111111-1111-1111-1111-111111111111')).toBe(true)
    expect(await revokeControllerSessionById('u1', 'nope')).toBe(false)
    db.query.mockResolvedValue({ rowCount: 3, rows: [] })
    expect(await revokeAllControllerSessions('u1', 'removed')).toBe(3)
  })
})
