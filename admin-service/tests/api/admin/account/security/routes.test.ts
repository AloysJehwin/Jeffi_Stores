import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/account-security', () => ({
  requireStepUp: vi.fn(),
  securityOverview: vi.fn(),
  savePreferredOrder: vi.fn(),
  addPasskey: vi.fn(),
  renameOwnPasskey: vi.fn(),
  removeOwnPasskey: vi.fn(),
  startTotp: vi.fn(),
  confirmTotp: vi.fn(),
  removeTotp: vi.fn(),
  stepUpChallenge: vi.fn(),
  stepUpVerify: vi.fn(),
  updatePolicy: vi.fn(),
}))

import * as overview from '@admin/app/api/(admin)/admin/account/security/route'
import * as passkeys from '@admin/app/api/(admin)/admin/account/security/passkeys/route'
import * as passkey from '@admin/app/api/(admin)/admin/account/security/passkeys/[id]/route'
import * as totp from '@admin/app/api/(admin)/admin/account/security/totp/route'
import * as stepUp from '@admin/app/api/(admin)/admin/account/security/step-up/route'
import * as policy from '@admin/app/api/(admin)/admin/account/security/policy/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import * as sec from '@/lib/auth/account-security'

const ID = '11111111-2222-3333-4444-555555555555'
const req = (method: string, body?: unknown) =>
  new NextRequest('http://admin.localhost/api/admin/account/security', { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) })
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const session = { adminId: 'a1', role: 'admin', scopes: [], sessionId: 's1' }
const ok = NextResponse.json({ ok: true })
const stepUpNeeded = () => NextResponse.json({ step_up_required: true }, { status: 403 })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(authenticateAdmin).mockResolvedValue(session as never)
  vi.mocked(sec.requireStepUp).mockResolvedValue(null)
  for (const f of ['securityOverview', 'savePreferredOrder', 'addPasskey', 'renameOwnPasskey', 'removeOwnPasskey', 'startTotp', 'confirmTotp', 'removeTotp', 'stepUpChallenge', 'stepUpVerify', 'updatePolicy'] as const) {
    vi.mocked(sec[f] as any).mockResolvedValue(f === 'securityOverview' ? { order: ['totp'] } : ok)
  }
})

describe('Account security routes', () => {
  it('refuse a caller without a browser session', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] } as never)
    expect((await overview.GET(req('GET'))).status).toBe(401)
    expect((await overview.PUT(req('PUT', {}))).status).toBe(401)
    expect((await passkeys.POST(req('POST', {}))).status).toBe(401)
    expect((await passkey.PATCH(req('PATCH', {}), ctx())).status).toBe(401)
    expect((await passkey.DELETE(req('DELETE'), ctx())).status).toBe(401)
    expect((await totp.POST(req('POST', {}))).status).toBe(401)
    expect((await totp.DELETE(req('DELETE'))).status).toBe(401)
    expect((await stepUp.GET(req('GET'))).status).toBe(401)
    expect((await stepUp.POST(req('POST', {}))).status).toBe(401)
    expect((await policy.PUT(req('PUT', {}))).status).toBe(401)
  })

  it('return the overview', async () => {
    const res = await overview.GET(req('GET'))
    expect(await res.json()).toEqual({ order: ['totp'] })
  })

  it('stop every change at the step-up check', async () => {
    vi.mocked(sec.requireStepUp).mockImplementation(async () => stepUpNeeded())
    expect((await overview.PUT(req('PUT', { methods: ['totp'] }))).status).toBe(403)
    expect((await passkeys.POST(req('POST', {}))).status).toBe(403)
    expect((await passkey.DELETE(req('DELETE'), ctx())).status).toBe(403)
    expect((await totp.POST(req('POST', {}))).status).toBe(403)
    expect((await totp.DELETE(req('DELETE'))).status).toBe(403)
    expect(sec.savePreferredOrder).not.toHaveBeenCalled()
    expect(sec.addPasskey).not.toHaveBeenCalled()
    expect(sec.removeOwnPasskey).not.toHaveBeenCalled()
    expect(sec.removeTotp).not.toHaveBeenCalled()
    expect(vi.mocked(sec.requireStepUp).mock.calls.every(c => c[2] === 'security')).toBe(true)
  })

  it('pass the request through once confirmed', async () => {
    await overview.PUT(req('PUT', { methods: ['passkey', 'totp'] }))
    expect(vi.mocked(sec.savePreferredOrder).mock.calls[0][2]).toEqual(['passkey', 'totp'])
    await passkeys.POST(req('POST', { challengeId: 'c', response: {}, name: 'Mac' }))
    expect(vi.mocked(sec.addPasskey).mock.calls[0][2]).toEqual({ challengeId: 'c', response: {}, name: 'Mac' })
    await passkey.PATCH(req('PATCH', { name: 'Work key' }), ctx())
    expect(vi.mocked(sec.renameOwnPasskey).mock.calls[0].slice(2)).toEqual([ID, 'Work key'])
    await passkey.DELETE(req('DELETE'), ctx())
    expect(vi.mocked(sec.removeOwnPasskey).mock.calls[0][2]).toBe(ID)
  })

  it('reject a malformed passkey id', async () => {
    expect((await passkey.PATCH(req('PATCH', { name: 'x' }), ctx('../x'))).status).toBe(404)
    expect((await passkey.DELETE(req('DELETE'), ctx('nope'))).status).toBe(404)
  })

  it('start or confirm the authenticator app by body', async () => {
    await totp.POST(req('POST', {}))
    expect(sec.startTotp).toHaveBeenCalled()
    await totp.POST(req('POST', { secret: 'S', code: '123456' }))
    expect(vi.mocked(sec.confirmTotp).mock.calls[0].slice(2)).toEqual(['S', '123456'])
  })

  it('serve the step-up challenge and verify it', async () => {
    await stepUp.GET(req('GET'))
    expect(sec.stepUpChallenge).toHaveBeenCalled()
    await stepUp.POST(req('POST', { method: 'totp', code: '123456' }))
    expect(vi.mocked(sec.stepUpVerify).mock.calls[0][2]).toEqual({ method: 'totp', code: '123456' })
  })

  it('let only an owner change the policy, behind a step-up', async () => {
    expect((await policy.PUT(req('PUT', { minFactors: 2 }))).status).toBe(403)
    expect(sec.updatePolicy).not.toHaveBeenCalled()
    vi.mocked(authenticateAdmin).mockResolvedValue({ ...session, role: 'super_admin' } as never)
    await policy.PUT(req('PUT', { minFactors: 2 }))
    expect(vi.mocked(sec.updatePolicy).mock.calls[0][2]).toEqual({ minFactors: 2 })
    expect(vi.mocked(sec.requireStepUp).mock.calls[0][2]).toBe('security')
  })
})
