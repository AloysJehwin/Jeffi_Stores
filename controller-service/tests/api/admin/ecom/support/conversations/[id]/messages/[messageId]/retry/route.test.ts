import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const svc = vi.hoisted(() => ({ retryTeamMessage: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/service', () => svc)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/conversations/[id]/messages/[messageId]/retry/route'

const ID = '11111111-1111-4111-8111-111111111111'
const MID = '22222222-2222-4222-8222-222222222222'
const retry = (id = ID, messageId = MID) => POST(new NextRequest('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id, messageId }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' })
  svc.retryTeamMessage.mockResolvedValue({ ok: true, message: { id: MID, status: 'sent', error: null }, conversation: { id: ID } })
})

describe('POST retry', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await retry()).status).toBe(401)
    expect(svc.retryTeamMessage).not.toHaveBeenCalled()
  })

  it('404s for a bad conversation or message uuid', async () => {
    expect((await retry('nope')).status).toBe(404)
    expect((await retry(ID, 'nope')).status).toBe(404)
    expect(svc.retryTeamMessage).not.toHaveBeenCalled()
  })

  it.each([[404, 'Message not found'], [409, 'Only a failed reply can be sent again']])('passes the lib %i through without auditing', async (status, error) => {
    svc.retryTeamMessage.mockResolvedValue({ ok: false, status, error })
    const res = await retry()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error })
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('retries, audits and returns the message and conversation', async () => {
    const res = await retry()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ message: { id: MID, status: 'sent', error: null }, conversation: { id: ID } })
    expect(svc.retryTeamMessage).toHaveBeenCalledWith(ID, MID, 'Asha Team')
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1', actorEmail: 'asha@jeffistores.in',
      action: 'send',
      entityType: 'owner_support_conversation',
      entityId: ID,
      metadata: { messageId: MID, status: 'sent', error: null, retry: true },
    })
  })
})
