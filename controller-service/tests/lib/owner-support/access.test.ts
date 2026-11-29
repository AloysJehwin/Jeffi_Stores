import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ requireController: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/gate', () => gate)
const page = vi.hoisted(() => ({ controllerPageScope: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/page', () => page)
const nav = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
vi.mock('next/navigation', () => nav)
const aud = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => aud)

import { SUPPORT_SCOPES, supportGate, supportPageGate } from '@controller/lib/owner-support/access'
import { auditSupport } from '@controller/lib/owner-support/audit'

const req = (method = 'GET') => new NextRequest('http://localhost/api/x', { method })
const member = { userId: 'cu-1', email: 'admin@jeffistores.in', name: 'Asha Rao', role: 'administrator', sessionId: 's-1' }

beforeEach(() => {
  vi.clearAllMocks()
  gate.requireController.mockResolvedValue(member)
})

describe('supportGate', () => {
  it('asks the controller gate for the support scope of each action', async () => {
    const r = req('POST')
    for (const a of ['read', 'reply', 'manage', 'tenant_write'] as const) {
      await supportGate(r, a)
      expect(gate.requireController).toHaveBeenLastCalledWith(r, SUPPORT_SCOPES[a])
    }
    expect(SUPPORT_SCOPES).toEqual({ read: 'support:read', reply: 'support:write', manage: 'support:write', tenant_write: 'support:write' })
  })

  it('passes the gate refusals (401, 403, step-up) through', async () => {
    const step = NextResponse.json({ error: 'Confirm it’s you to continue.', step_up_required: true, methods: ['totp'] }, { status: 403 })
    gate.requireController.mockResolvedValue(step)
    expect(await supportGate(req('POST'), 'reply')).toBe(step)
  })

  it('returns the controller member as the principal', async () => {
    expect(await supportGate(req(), 'read')).toEqual({ controllerUserId: 'cu-1', name: 'Asha Rao', email: 'admin@jeffistores.in', role: 'administrator' })
    gate.requireController.mockResolvedValue({ ...member, name: null })
    expect((await supportGate(req(), 'read')) as any).toMatchObject({ name: 'admin@jeffistores.in' })
  })
})

describe('supportPageGate', () => {
  it('404s without the scope and returns the principal otherwise', async () => {
    page.controllerPageScope.mockResolvedValue(null)
    await expect(supportPageGate()).rejects.toThrow('NEXT_NOT_FOUND')
    page.controllerPageScope.mockResolvedValue(member)
    expect(await supportPageGate('read')).toMatchObject({ controllerUserId: 'cu-1', name: 'Asha Rao' })
    expect(page.controllerPageScope).toHaveBeenLastCalledWith('support:read')
    await supportPageGate('manage')
    expect(page.controllerPageScope).toHaveBeenLastCalledWith('support:write')
  })
})

describe('auditSupport', () => {
  it('writes one controller audit entry tagged support, with the diff in the metadata', async () => {
    const p = { controllerUserId: 'cu-1', name: 'A', email: 'a@x.in', role: 'administrator' }
    await auditSupport(p, { action: 'update', entityType: 'tenant', entityId: 't-1', summary: 'Trial extended', metadata: { days: 3 } })
    expect(aud.controllerAudit).toHaveBeenCalledWith({
      actorId: 'cu-1',
      actorEmail: 'a@x.in',
      action: 'update',
      entityType: 'tenant',
      entityId: 't-1',
      summary: 'Trial extended',
      metadata: { days: 3, source: 'support' },
      request: null,
    })
    const diff = { status: { from: 'open', to: 'resolved' } }
    await auditSupport(p, { action: 'send', entityType: 'owner_support_conversation', entityId: 'c-1', summary: 's', diff }, req())
    expect(aud.controllerAudit.mock.calls[1][0].metadata).toEqual({ diff, source: 'support' })
  })
})
