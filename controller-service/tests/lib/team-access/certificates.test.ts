import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }))
const cp = vi.hoisted(() => ({ query: vi.fn() }))
const gen = vi.hoisted(() => vi.fn())
const recordPortalCert = vi.hoisted(() => vi.fn())
const sendCertInviteEmail = vi.hoisted(() => vi.fn())
const revokeAllControllerSessions = vi.hoisted(() => vi.fn())

vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => cp }))
vi.mock('@/lib/tenancy/certificates', () => ({ generateClientCertificate: gen }))
vi.mock('@/lib/tenancy/portal-certs', () => ({ recordPortalCert }))
vi.mock('@/lib/tenancy/cert-delivery', () => ({ certPortalUrl: () => 'https://certificate.jeffistores.in' }))
vi.mock('@/lib/email/certificates', () => ({ sendCertInviteEmail }))
vi.mock('@/lib/controller-auth/sessions', () => ({ revokeAllControllerSessions }))
vi.mock('@/lib/auth/admin-principal', () => ({
  normaliseCertSerial: (raw: string) => (raw || '').toLowerCase().replace(/^0+/, '') || '0',
}))

import { issueMemberCertificate, revokeMemberCertificates, memberCertificates, PORTAL_ROLE } from '@controller/lib/team-access/certificates'

const member = { id: 'u1', email: 'dev+ops@jeffi.test', name: 'Dev' }
const expires = new Date('2027-11-30T00:00:00Z')

describe('controller member certificates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    db.query.mockResolvedValue({ rows: [] })
    cp.query.mockResolvedValue({ rows: [] })
    gen.mockResolvedValue({ p12Buffer: Buffer.from('p12'), p12Password: 'pw', serialNumber: '00AB12', expiresAt: expires, downloadToken: 'tok' })
  })

  it('issues an OU=Controller certificate, stores the normalised serial, records it for the portal and emails the invite', async () => {
    const out = await issueMemberCertificate(member, 'admin-1')
    expect(gen).toHaveBeenCalledWith('dev_ops@jeffi.test', 'u1', 'Controller')
    expect(db.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO controller_certificates'), ['u1', 'ab12', 'dev_ops@jeffi.test', expires])
    expect(recordPortalCert).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, serial: '00AB12', role: PORTAL_ROLE, issuedTo: member.email, storeName: 'Jeffi Controller' }))
    expect(sendCertInviteEmail).toHaveBeenCalledWith(member.email, 'Dev', 'Controller member', undefined, { controller: true })
    expect(out).toEqual({ serial: 'ab12', expiresAt: expires.toISOString(), portalUrl: 'https://certificate.jeffistores.in' })
    // The previous live certificate is replaced first, without signing the member out.
    expect(db.query.mock.calls[0][0]).toContain('UPDATE controller_certificates SET revoked_at')
    expect(db.query.mock.calls[0][1]).toEqual(['u1', 'admin-1', 'replaced'])
    expect(revokeAllControllerSessions).not.toHaveBeenCalled()
  })

  it('revokes live certificates, mirrors them to the portal and ends the sessions', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ serial: 'ab12' }] })
    expect(await revokeMemberCertificates('u1', 'admin-1', 'suspended')).toBe(1)
    expect(cp.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE portal_certs SET revoked_at'), [['ab12']])
    expect(revokeAllControllerSessions).toHaveBeenCalledWith('u1', 'certificate_revoked')
  })

  it('keeps revoking when the portal mirror fails', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ serial: 'ab12' }] })
    cp.query.mockRejectedValueOnce(new Error('down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await revokeMemberCertificates('u1', null, 'removed')).toBe(1)
    expect(revokeAllControllerSessions).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('reports each member\'s latest certificate and whether it was downloaded', async () => {
    db.queryMany.mockResolvedValue([{ user_id: 'u1', serial: 'ab12', expires_at: expires.toISOString(), revoked_at: null }])
    cp.query.mockResolvedValue({ rows: [{ serial: 'ab12' }] })
    const map = await memberCertificates(['u1', 'u2'])
    expect(map.get('u1')).toEqual({ serial: 'ab12', expires_at: expires.toISOString(), revoked_at: null, downloaded: true })
    expect(map.has('u2')).toBe(false)
    expect((await memberCertificates([])).size).toBe(0)
  })
})
