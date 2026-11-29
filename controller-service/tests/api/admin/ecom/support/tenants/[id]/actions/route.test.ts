import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ tenantExists: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const actions = vi.hoisted(() => ({
  resendOwnerEmail: vi.fn<(...a: any[]) => any>(),
  retryProvisioning: vi.fn<(...a: any[]) => any>(),
  extendTrial: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/actions', () => actions)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/tenants/[id]/actions/route'

const TID = '11111111-1111-4111-8111-111111111111'
const LID = '22222222-2222-4222-8222-222222222222'
const act = (body: unknown, id = TID) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })
const trial = { action: 'extend_trial', lineId: LID, days: 7, reason: 'Needs more time' }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' })
  store.tenantExists.mockResolvedValue(true)
  actions.resendOwnerEmail.mockResolvedValue({ ok: true, message: 'Welcome email sent' })
  actions.retryProvisioning.mockResolvedValue({ ok: true, message: 'Retry queued', detail: 'job-1' })
  actions.extendTrial.mockResolvedValue({ ok: true, message: 'Trial extended by 7 days' })
})

describe('POST tenant actions', () => {
  it('passes the gate refusal through (tenant_write)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await act({ action: 'resend_email', email: 'welcome' })).status).toBe(401)
    expect(store.tenantExists).not.toHaveBeenCalled()
    expect(gate.supportGate.mock.calls[0][1]).toBe('tenant_write')
  })

  it.each([
    [{}],
    [{ action: 'nope' }],
    [{ action: 'resend_email', email: 'invoice' }],
    [{ action: 'retry_provisioning', fromStep: '' }],
    [{ action: 'retry_provisioning', fromStep: 'x'.repeat(65) }],
    [{ ...trial, days: 0 }],
    [{ ...trial, days: 31 }],
    [{ ...trial, days: 1.5 }],
    [{ ...trial, reason: 'ab' }],
    [{ ...trial, lineId: 'nope' }],
    ['not json'],
  ])('400s for a bad body %#', async body => {
    expect((await act(body)).status).toBe(400)
    expect(store.tenantExists).not.toHaveBeenCalled()
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('404s for an unknown store without auditing', async () => {
    store.tenantExists.mockResolvedValue(false)
    const res = await act({ action: 'resend_email', email: 'welcome' })
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ ok: false, message: 'Store not found' })
    expect(actions.resendOwnerEmail).not.toHaveBeenCalled()
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('resend_email: 200 and audited as send', async () => {
    const res = await act({ action: 'resend_email', email: 'welcome' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, message: 'Welcome email sent' })
    expect(actions.resendOwnerEmail).toHaveBeenCalledWith(TID, 'welcome')
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1', actorEmail: 'asha@jeffistores.in',
      action: 'send',
      entityType: 'tenant',
      entityId: TID,
      summary: 'Tenant 360 resend email: Welcome email sent',
      metadata: { source: 'support', action: 'resend_email', email: 'welcome', ok: true },
    })
  })

  it('retry_provisioning: passes fromStep and audits the detail', async () => {
    const res = await act({ action: 'retry_provisioning', fromStep: ' dns ' })
    expect(res.status).toBe(200)
    expect(actions.retryProvisioning).toHaveBeenCalledWith(TID, 'dns')
    const a = audit.controllerAudit.mock.calls[0][0]
    expect(a).toMatchObject({ action: 'update', entityType: 'tenant', entityId: TID })
    expect(a.metadata).toEqual({ source: 'support', action: 'retry_provisioning', fromStep: 'dns', ok: true, detail: 'job-1' })
  })

  it('retry_provisioning without fromStep passes undefined', async () => {
    await act({ action: 'retry_provisioning' })
    expect(actions.retryProvisioning).toHaveBeenCalledWith(TID, undefined)
  })

  it('extend_trial: calls the lib with line and days and audits the reason', async () => {
    const res = await act(trial)
    expect(res.status).toBe(200)
    expect(actions.extendTrial).toHaveBeenCalledWith(TID, LID, 7)
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toEqual({ source: 'support', ...trial, ok: true })
    expect(audit.controllerAudit.mock.calls[0][0].action).toBe('update')
  })

  it('accepts days 1 and 30', async () => {
    expect((await act({ ...trial, days: 1 })).status).toBe(200)
    expect((await act({ ...trial, days: 30 })).status).toBe(200)
  })

  it('a refused action is 409 with its message and is still audited without detail', async () => {
    actions.retryProvisioning.mockResolvedValue({ ok: false, message: 'Nothing to retry', detail: 'ignored' })
    const res = await act({ action: 'retry_provisioning' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, message: 'Nothing to retry' })
    const a = audit.controllerAudit.mock.calls[0][0]
    expect(a.metadata.ok).toBe(false)
    expect(a.metadata).not.toHaveProperty('detail')
    expect(a.entityType).toBe('tenant')
  })

  it('a thrown lib error becomes 409 with its (200-char) message and is audited', async () => {
    actions.extendTrial.mockRejectedValue(new Error('x'.repeat(300)))
    const res = await act(trial)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, message: 'x'.repeat(200) })
    expect(audit.controllerAudit).toHaveBeenCalledTimes(1)
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ entityType: 'tenant', entityId: TID, metadata: expect.objectContaining({ ok: false }) })
  })

  it('a non-Error throw gets the generic message', async () => {
    actions.resendOwnerEmail.mockRejectedValue('boom')
    const res = await act({ action: 'resend_email', email: 'verification' })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ ok: false, message: 'The action failed' })
  })
})
