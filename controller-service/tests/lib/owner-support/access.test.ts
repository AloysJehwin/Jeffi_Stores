import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ authenticateAdmin: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/auth/jwt', () => auth)
const sess = vi.hoisted(() => ({ getAdminSession: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/auth/admin-auth', () => sess)
const ctl = vi.hoisted(() => ({ controllerSessionVerdict: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/auth/controller-session', () => ctl)
const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('next/navigation', () => nav)
const aud = vi.hoisted(() => ({ logAdminAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/admin-audit', () => aud)

import { SUPPORT_SCOPES, supportGate, supportPageGate, supportScopeRefusal } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'

const req = (method = 'GET') => new NextRequest('http://localhost/api/x', { method })
const owner = { adminId: 'a-1', sessionId: 's-1', role: 'administrator', email: 'admin@jeffistores.in', scopes: ['x'], first_name: 'Asha', last_name: 'Rao' }

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.CONTROLLER_OWNER_EMAILS
  ctl.controllerSessionVerdict.mockResolvedValue(null)
})

describe('supportGate', () => {
  it('401s without a session and 403s anyone but a controller owner', async () => {
    auth.authenticateAdmin.mockResolvedValue(null)
    expect(((await supportGate(req(), 'read')) as NextResponse).status).toBe(401)
    auth.authenticateAdmin.mockResolvedValue({ ...owner, email: 'other@jeffistores.in' })
    const res = (await supportGate(req(), 'read')) as NextResponse
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Not available on the controller' })
    auth.authenticateAdmin.mockResolvedValue({ ...owner, role: 'super_admin' })
    expect(((await supportGate(req(), 'read')) as NextResponse).status).toBe(403)
    expect(ctl.controllerSessionVerdict).not.toHaveBeenCalled()
  })

  it('needs a controller session, and a fresh step-up for writes, on any host', async () => {
    auth.authenticateAdmin.mockResolvedValue(owner)
    ctl.controllerSessionVerdict.mockResolvedValue({ status: 403, body: { error: 'Confirm it’s you to continue.', step_up_required: true, methods: ['totp'] } })
    const res = (await supportGate(req('POST'), 'reply')) as NextResponse
    expect(res.status).toBe(403)
    expect((await res.json()).step_up_required).toBe(true)
    expect(ctl.controllerSessionVerdict).toHaveBeenCalledWith({ adminId: 'a-1', sessionId: 's-1' }, 'POST')
  })

  it('returns the principal: no controller user id until controller users exist', async () => {
    auth.authenticateAdmin.mockResolvedValue({ ...owner, email: 'ADMIN@jeffistores.in' })
    expect(await supportGate(req(), 'read')).toEqual({ adminId: 'a-1', controllerUserId: null, name: 'Asha Rao', email: 'ADMIN@jeffistores.in', scopes: ['x'] })
    process.env.CONTROLLER_OWNER_EMAILS = 'ops@x.in'
    auth.authenticateAdmin.mockResolvedValue({ adminId: 'a-2', role: 'administrator', email: 'ops@x.in' })
    expect(await supportGate(req(), 'read')).toMatchObject({ adminId: 'a-2', name: 'ops@x.in', scopes: [] })
  })
})

describe('supportPageGate', () => {
  it('404s a refused session and returns the principal otherwise', async () => {
    sess.getAdminSession.mockResolvedValue(null)
    await expect(supportPageGate()).rejects.toThrow('NEXT_NOT_FOUND')
    sess.getAdminSession.mockResolvedValue({ ...owner, tenantId: 'store-1' })
    await expect(supportPageGate()).rejects.toThrow('NEXT_NOT_FOUND')
    sess.getAdminSession.mockResolvedValue({ ...owner, displayName: 'Asha R' })
    expect(await supportPageGate('read')).toMatchObject({ adminId: 'a-1', controllerUserId: null, name: 'Asha R' })
    sess.getAdminSession.mockResolvedValue({ adminId: 'a-1', role: 'administrator', email: 'admin@jeffistores.in' })
    expect((await supportPageGate()).name).toBe('admin@jeffistores.in')
  })
})

describe('scopes hook', () => {
  it('names a support scope per action and refuses nobody yet', () => {
    expect(SUPPORT_SCOPES).toEqual({ read: 'support:read', reply: 'support:write', manage: 'support:write', tenant_write: 'support:tenants' })
    expect(supportScopeRefusal({ adminId: 'a', controllerUserId: null, name: 'A', email: null, scopes: [] }, 'tenant_write')).toBeNull()
  })
})

describe('auditSupport', () => {
  it('writes one admin_audit_log entry tagged support, with the controller user once there is one', async () => {
    const p = { adminId: 'a-1', controllerUserId: null, name: 'A', email: null, scopes: [] }
    await auditSupport(p, { action: 'update', entityType: 'tenant', entityId: 't-1', summary: 'Trial extended', metadata: { days: 3 } })
    expect(aud.logAdminAudit).toHaveBeenCalledWith({ adminId: 'a-1', action: 'update', entityType: 'tenant', entityId: 't-1', summary: 'Trial extended', diff: null, metadata: { days: 3, source: 'support' }, request: null })
    await auditSupport({ ...p, controllerUserId: 'cu-1' }, { action: 'send', entityType: 'owner_support_conversation', entityId: 'c-1', summary: 's' }, req())
    expect(aud.logAdminAudit.mock.calls[1][0].metadata).toEqual({ source: 'support', controllerUserId: 'cu-1' })
  })
})
