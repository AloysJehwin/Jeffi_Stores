import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
// Step-ups are covered in account-security; they pass here.
vi.mock('@/lib/auth/account-security', () => ({ requireStepUp: vi.fn(async () => null) }))
vi.mock('@/lib/auth/admin-certificates', () => ({ revokeAdminCertificate: vi.fn(), signOutAdminSessions: vi.fn(async () => 1) }))

import { DELETE } from '@admin/app/api/(admin)/admin/users/[id]/certificates/[certId]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { revokeAdminCertificate, signOutAdminSessions } from '@/lib/auth/admin-certificates'

const mockAuth = vi.mocked(authenticateAdmin)
const mockRevoke = vi.mocked(revokeAdminCertificate)
const mockSignOut = vi.mocked(signOutAdminSessions)

const MEMBER = '11111111-1111-4111-8111-111111111111'
const CERT = '22222222-2222-4222-8222-222222222222'
const owner = { adminId: '33333333-3333-4333-8333-333333333333', email: 'owner@example.com', role: 'super_admin', scopes: ['team:write'], sessionId: 'sess-owner' }

const del = (id = MEMBER, certId = CERT) =>
  DELETE(new NextRequest(`http://localhost/api/admin/users/${id}/certificates/${certId}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id, certId }),
  })

describe('DELETE /api/admin/users/[id]/certificates/[certId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRevoke.mockResolvedValue({ ok: true, serial: 'ab12' })
  })

  it('refuses anyone but the owner', async () => {
    mockAuth.mockResolvedValue({ adminId: 'a2', role: 'admin', scopes: [] } as any)
    expect((await del()).status).toBe(403)
    expect(mockRevoke).not.toHaveBeenCalled()
  })

  it('404s ids that are not uuids and certificates that are not the member’s', async () => {
    mockAuth.mockResolvedValue(owner as any)
    expect((await del(MEMBER, 'nope')).status).toBe(404)
    expect(mockRevoke).not.toHaveBeenCalled()
    mockRevoke.mockResolvedValue({ ok: false, reason: 'not_found' })
    expect((await del()).status).toBe(404)
  })

  it('keeps an owner’s last live certificate', async () => {
    mockAuth.mockResolvedValue(owner as any)
    mockRevoke.mockResolvedValue({ ok: false, reason: 'last_owner_cert' })
    const res = await del()
    expect(res.status).toBe(409)
    expect(mockSignOut).not.toHaveBeenCalled()
  })

  it('revokes that one certificate and signs the member out', async () => {
    mockAuth.mockResolvedValue(owner as any)
    const res = await del()
    expect(res.status).toBe(200)
    expect(mockRevoke).toHaveBeenCalledWith(MEMBER, CERT, 'owner@example.com')
    expect(mockSignOut).toHaveBeenCalledWith(MEMBER, null)
  })

  it('keeps the caller’s own session when they revoke one of their own certificates', async () => {
    mockAuth.mockResolvedValue(owner as any)
    await del(owner.adminId)
    expect(mockSignOut).toHaveBeenCalledWith(owner.adminId, 'sess-owner')
  })
})
