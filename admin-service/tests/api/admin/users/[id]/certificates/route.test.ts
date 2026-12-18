import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
// Step-ups are covered in account-security; they pass here.
vi.mock('@/lib/auth/account-security', () => ({ requireStepUp: vi.fn(async () => null) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/email', () => ({ sendCertInviteEmail: vi.fn() }))
vi.mock('@/lib/auth/admin-certificates', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth/admin-certificates')>()),
  issueAdminCertificate: vi.fn(),
  revokeAdminCertificate: vi.fn(),
  liveCertCount: vi.fn(async () => 1),
}))

import { POST } from '@admin/app/api/(admin)/admin/users/[id]/certificates/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { sendCertInviteEmail } from '@/lib/email'
import { issueAdminCertificate, liveCertCount, revokeAdminCertificate } from '@/lib/auth/admin-certificates'

const mockAuth = vi.mocked(authenticateAdmin)
const mockQueryOne = vi.mocked(queryOne)
const mockInvite = vi.mocked(sendCertInviteEmail)
const mockIssue = vi.mocked(issueAdminCertificate)
const mockLive = vi.mocked(liveCertCount)

const owner = { adminId: 'owner-1', role: 'super_admin', scopes: ['team:write'], sessionId: 's1' }
const params = Promise.resolve({ id: 'admin-abc' })
const member = { role: 'moderator', is_active: true, email: 'mod@example.com', name: 'Mod One' }

const post = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/admin/users/admin-abc/certificates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params }
  )

describe('POST /api/admin/users/[id]/certificates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockLive.mockResolvedValue(1)
    mockQueryOne.mockResolvedValue(member as any)
    mockInvite.mockResolvedValue({ success: true, messageId: 'm1' } as any)
    mockIssue.mockResolvedValue({
      id: 'cert-2',
      serialNumber: 'ab12',
      commonName: 'mod@example.com',
      expiresAt: new Date('2027-12-17T00:00:00Z'),
      downloadToken: 'tok',
      p12Buffer: Buffer.from('p12'),
      p12Password: 'pw',
    })
  })

  it('refuses anyone but the owner', async () => {
    mockAuth.mockResolvedValue({ adminId: 'a2', role: 'admin', scopes: ['settings:write'] } as any)
    expect((await post({ label: 'Phone' })).status).toBe(403)
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('needs a device label of at most 40 characters', async () => {
    mockAuth.mockResolvedValue(owner as any)
    expect((await post({ label: '  ' })).status).toBe(400)
    expect((await post({ label: 'x'.repeat(41) })).status).toBe(400)
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('404s an unknown member or a service account', async () => {
    mockAuth.mockResolvedValue(owner as any)
    mockQueryOne.mockResolvedValue(null)
    expect((await post({ label: 'Phone' })).status).toBe(404)
    expect(String(mockQueryOne.mock.calls[0][0])).toContain("IS DISTINCT FROM 'service_account'")
  })

  it('refuses an inactive member and one at the live-certificate limit', async () => {
    mockAuth.mockResolvedValue(owner as any)
    mockQueryOne.mockResolvedValue({ ...member, is_active: false } as any)
    expect((await post({ label: 'Phone' })).status).toBe(409)
    mockQueryOne.mockResolvedValue(member as any)
    mockLive.mockResolvedValue(5)
    expect((await post({ label: 'Phone' })).status).toBe(409)
    expect(mockIssue).not.toHaveBeenCalled()
  })

  it('issues another certificate with its label, keeps the existing ones and sends the portal invite', async () => {
    mockAuth.mockResolvedValue(owner as any)
    const res = await post({ label: '  Phone  ' })
    expect(res.status).toBe(200)
    expect(mockIssue).toHaveBeenCalledWith({ adminId: 'admin-abc', email: 'mod@example.com', role: 'moderator', label: 'Phone' })
    expect(vi.mocked(revokeAdminCertificate)).not.toHaveBeenCalled()
    expect(mockInvite).toHaveBeenCalledWith('mod@example.com', 'Mod One', 'moderator')
    const body = await res.json()
    expect(body.certificate).toMatchObject({ id: 'cert-2', label: 'Phone', serialNumber: 'ab12' })
    expect(body.emailSent).toBe(true)
    // Portal-only delivery: nothing secret goes back to the browser.
    expect(JSON.stringify(body)).not.toMatch(/p12|pw/)
  })
})
