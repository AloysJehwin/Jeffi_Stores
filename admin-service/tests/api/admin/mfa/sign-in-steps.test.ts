import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/admin-login', () => ({
  sendSecondFactor: vi.fn(),
  verifySecondFactorPasskey: vi.fn(),
  enrollPasskeyAtSignIn: vi.fn(),
}))

import { POST as challengeRoute } from '@admin/app/api/(admin)/admin/mfa/challenge/route'
import { POST as passkeyRoute } from '@admin/app/api/(admin)/admin/mfa/passkey/route'
import { POST as enrollPasskeyRoute } from '@admin/app/api/(admin)/admin/mfa/enroll-passkey/route'
import { sendSecondFactor, verifySecondFactorPasskey, enrollPasskeyAtSignIn } from '@/lib/auth/admin-login'

const req = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://admin.localhost${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })
const ok = () => NextResponse.json({ ok: true })

beforeEach(() => vi.clearAllMocks())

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
