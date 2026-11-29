import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/admin-login', () => ({
  passkeyIdentity: vi.fn(),
  sendSecondFactor: vi.fn(),
  verifySecondFactorPasskey: vi.fn(),
  enrollPasskeyAtSignIn: vi.fn(),
}))
vi.mock('@/lib/auth/admin-identity', () => ({ enforceCertGate: vi.fn() }))

import { POST as passkeyIdentityRoute } from '@admin/app/api/(admin)/admin/auth/passkey/route'
import { POST as challengeRoute } from '@admin/app/api/(admin)/admin/mfa/challenge/route'
import { POST as passkeyRoute } from '@admin/app/api/(admin)/admin/mfa/passkey/route'
import { POST as enrollPasskeyRoute } from '@admin/app/api/(admin)/admin/mfa/enroll-passkey/route'
import { passkeyIdentity, sendSecondFactor, verifySecondFactorPasskey, enrollPasskeyAtSignIn } from '@/lib/auth/admin-login'
import { enforceCertGate } from '@/lib/auth/admin-identity'

const req = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://admin.localhost${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })
const ok = () => NextResponse.json({ ok: true })

beforeEach(() => vi.clearAllMocks())

describe('POST /api/admin/auth/passkey', () => {
  it('hands the body to the passkey identity step on the admin surface', async () => {
    vi.mocked(passkeyIdentity).mockResolvedValue(ok())
    const res = await passkeyIdentityRoute(req('/api/admin/auth/passkey', { challengeId: 'c', response: { id: 'x' } }))
    expect(res.status).toBe(200)
    expect(vi.mocked(passkeyIdentity).mock.calls[0][1]).toEqual({ challengeId: 'c', response: { id: 'x' } })
    expect(vi.mocked(passkeyIdentity).mock.calls[0][2]).toBe('admin')
  })

  it('applies the certificate gate to the admin the passkey names', async () => {
    let gateResult: unknown
    vi.mocked(passkeyIdentity).mockImplementation(async (_r, _b, _s, gate) => {
      gateResult = await gate({ id: 'a1', role: 'admin' } as never)
      return ok()
    })
    vi.mocked(enforceCertGate).mockResolvedValue({ ok: false, status: 403, error: 'A client certificate is required' })
    await passkeyIdentityRoute(req('/api/admin/auth/passkey', {}, { 'x-client-cert-cn': 'cn', 'x-client-cert-serial': 'ab' }))
    expect(enforceCertGate).toHaveBeenCalledWith({ id: 'a1', role: 'admin' }, 'cn', 'ab')
    expect(gateResult).toEqual({ ok: false, status: 403, error: 'A client certificate is required' })
  })

  it('answers 500 when the step throws', async () => {
    vi.mocked(passkeyIdentity).mockRejectedValue(new Error('db down'))
    expect((await passkeyIdentityRoute(req('/api/admin/auth/passkey', {}))).status).toBe(500)
  })
})

describe('second-factor and enrolment steps', () => {
  it('sends a text or email code for the ticket', async () => {
    vi.mocked(sendSecondFactor).mockResolvedValue(NextResponse.json({ sent: true }))
    const res = await challengeRoute(req('/api/admin/mfa/challenge', { ticket: 't', method: 'phone' }))
    expect(await res.json()).toEqual({ sent: true })
    expect(vi.mocked(sendSecondFactor).mock.calls[0].slice(1)).toEqual([{ ticket: 't', method: 'phone' }, 'admin'])
  })

  it('verifies a second-factor passkey on the admin surface', async () => {
    vi.mocked(verifySecondFactorPasskey).mockResolvedValue(ok())
    await passkeyRoute(req('/api/admin/mfa/passkey', { ticket: 't' }))
    expect(vi.mocked(verifySecondFactorPasskey).mock.calls[0][1]).toEqual({ ticket: 't' })
    expect(vi.mocked(verifySecondFactorPasskey).mock.calls[0][2]).toBe('admin')
  })

  it('enrols a passkey during sign-in', async () => {
    vi.mocked(enrollPasskeyAtSignIn).mockResolvedValue(ok())
    await enrollPasskeyRoute(req('/api/admin/mfa/enroll-passkey', { ticket: 't', name: 'Mac' }))
    expect(vi.mocked(enrollPasskeyAtSignIn).mock.calls[0][1]).toEqual({ ticket: 't', name: 'Mac' })
  })

  it('answers 500 rather than leaking an error', async () => {
    vi.mocked(sendSecondFactor).mockRejectedValue(new Error('x'))
    vi.mocked(verifySecondFactorPasskey).mockRejectedValue(new Error('x'))
    vi.mocked(enrollPasskeyAtSignIn).mockRejectedValue(new Error('x'))
    expect((await challengeRoute(req('/api/admin/mfa/challenge', {}))).status).toBe(500)
    expect((await passkeyRoute(req('/api/admin/mfa/passkey', {}))).status).toBe(500)
    expect((await enrollPasskeyRoute(req('/api/admin/mfa/enroll-passkey', {}))).status).toBe(500)
  })
})
