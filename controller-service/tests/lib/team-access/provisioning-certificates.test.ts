import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ users: [] as any[], certs: new Map<string, any>(), mode: 'dry_run', fail: new Set<string>() }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/users', () => ({ listControllerUsers: vi.fn(async () => h.users) }))
vi.mock('@controller/lib/team-access/certificates', () => ({
  memberCertificates: vi.fn(async (ids: string[]) => new Map(ids.filter(id => h.certs.has(id)).map(id => [id, h.certs.get(id)]))),
  issueMemberCertificate: vi.fn(async (m: any) => {
    if (h.fail.has(m.id)) throw new Error('openssl missing')
    return { serial: 'new1', expiresAt: '2027-12-02T00:00:00.000Z', portalUrl: 'https://certificate.jeffi.test' }
  }),
}))
vi.mock('@controller/lib/team-access/provisioning/settings', () => ({ readModes: vi.fn(async () => ({ certificate: h.mode })) }))

import { planCertificate, rotateCertificates, ROTATE_DAYS } from '@controller/lib/team-access/provisioning/certificates'
import { issueMemberCertificate } from '@controller/lib/team-access/certificates'
import { controllerAudit } from '@/lib/controller-auth/audit'

const NOW = Date.parse('2026-12-02T00:00:00Z')
const DAY = 86_400_000
const cert = (days: number, p: any = {}) => ({ serial: 'old1', expires_at: new Date(NOW + days * DAY).toISOString(), revoked_at: null, downloaded: true, ...p })
const m = (p: any = {}) => ({ id: 'u1', email: 'dev@x.test', name: 'Dev', status: 'active', owner: false, ...p })

beforeEach(() => {
  h.users = []
  h.certs.clear()
  h.mode = 'dry_run'
  h.fail.clear()
  vi.clearAllMocks()
})

describe('planCertificate', () => {
  it('reads the state and what the sweep would do', () => {
    expect(planCertificate(m(), cert(200), NOW)).toMatchObject({ state: 'downloaded', daysLeft: 200, action: null })
    expect(planCertificate(m(), cert(200, { downloaded: false }), NOW)).toMatchObject({ state: 'not_downloaded', action: null })
    expect(planCertificate(m(), cert(ROTATE_DAYS - 1), NOW)).toMatchObject({ state: 'expiring', daysLeft: 29, action: 'rotate' })
    expect(planCertificate(m(), cert(-1), NOW)).toMatchObject({ state: 'expired', action: 'issue' })
    expect(planCertificate(m(), null, NOW)).toMatchObject({ state: 'none', action: 'issue' })
  })

  it('leaves revoked certificates, members who aren’t active and owners alone', () => {
    expect(planCertificate(m(), cert(10, { revoked_at: '2026-12-01T00:00:00Z' }), NOW)).toMatchObject({ state: 'revoked', action: null, daysLeft: null })
    expect(planCertificate(m({ status: 'suspended' }), cert(10), NOW).action).toBeNull()
    expect(planCertificate(m({ status: 'invited' }), null, NOW).action).toBeNull()
    expect(planCertificate(m({ owner: true }), null, NOW)).toMatchObject({ state: 'owner', action: null })
  })
})

describe('rotateCertificates', () => {
  beforeEach(() => {
    h.users = [m({ id: 'u1' }), m({ id: 'u2', email: 'b@x.test' }), m({ id: 'u3', email: 'c@x.test' }), m({ id: 'o1', owner: true }), m({ id: 's1', status: 'suspended' })]
    h.certs.set('u1', cert(Math.floor((Date.now() - NOW) / DAY) + 10))
    h.certs.set('u2', cert(Math.floor((Date.now() - NOW) / DAY) + 300))
  })

  it('only plans in dry run, and does nothing when off', async () => {
    expect(await rotateCertificates()).toEqual({ mode: 'dry_run', planned: 2, issued: 0, failed: 0 })
    expect(issueMemberCertificate).not.toHaveBeenCalled()
    h.mode = 'off'
    expect(await rotateCertificates()).toEqual({ mode: 'off', planned: 0, issued: 0, failed: 0 })
  })

  it('live: rotates keeping the old one, issues to members without one, audits each', async () => {
    h.mode = 'live'
    h.fail.add('u3')
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await rotateCertificates()).toEqual({ mode: 'live', planned: 2, issued: 1, failed: 1 })
    expect(vi.mocked(issueMemberCertificate).mock.calls.map(c => [c[0].id, c[1], c[2]])).toEqual([
      ['u1', null, { keepCurrent: true }],
      ['u3', null, { keepCurrent: false }],
    ])
    expect(vi.mocked(controllerAudit).mock.calls.map(c => c[0].action)).toEqual(['member_certificate_rotated'])
    err.mockRestore()
  })
})
