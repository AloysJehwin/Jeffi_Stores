import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const ai = vi.hoisted(() => ({ draftReply: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/ai-draft', () => ai)

import { POST } from '@controller/app/api/(admin)/admin/ecom/support/conversations/[id]/draft/route'

const ID = '11111111-1111-4111-8111-111111111111'
const draft = (id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST' }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ adminId: 'a-1', controllerUserId: null, name: 'Asha Team', email: 'admin@jeffistores.in', scopes: [] })
  ai.draftReply.mockResolvedValue('Hi there')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('POST draft', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await draft()).status).toBe(401)
    expect(ai.draftReply).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid', async () => {
    expect((await draft('nope')).status).toBe(404)
    expect(ai.draftReply).not.toHaveBeenCalled()
  })

  it('404s when the conversation is gone', async () => {
    ai.draftReply.mockResolvedValue(null)
    expect((await draft()).status).toBe(404)
  })

  it('returns the drafted text', async () => {
    const res = await draft()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ text: 'Hi there' })
    expect(ai.draftReply).toHaveBeenCalledWith(ID, 'Asha Team')
  })

  it('503s when the draft throws', async () => {
    ai.draftReply.mockRejectedValue(new Error('gateway down'))
    const res = await draft()
    expect(res.status).toBe(503)
    expect((await res.json()).error).toContain("couldn't draft")
  })

  it('503s when a non-Error is thrown', async () => {
    ai.draftReply.mockRejectedValue('boom')
    expect((await draft()).status).toBe(503)
  })
})
