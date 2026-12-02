import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ start: vi.fn(), getAgent: vi.fn(), state: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: m.getAgent }))
vi.mock('@controller/lib/outreach/program-state', () => ({
  getProgramState: m.state,
  ProgramStateError: class ProgramStateError extends Error {},
}))
vi.mock('@controller/lib/outreach/worker', () => {
  class TestCallError extends Error {
    constructor(message: string, public status: number, public callId?: string) {
      super(message)
    }
  }
  return { startTestCall: m.start, TestCallError }
})

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/test-call/route'
import { TestCallError } from '@controller/lib/outreach/worker'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const SKILL = '11111111-1111-4111-8111-111111111111'
const lead = { phone: '9876543210', language: 'ta', businessName: 'Acme Sweets', source: 'maps', category: 'Sweets', city: 'Pune', ownerName: 'Asha' }
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/ecom/outreach/test-call', { method: 'POST', body: JSON.stringify(body) }))
const spec = (type: string, required: boolean, role: string | null = null) => ({ type, required, role, description: null, enum: null })
const agent = (inputs: Record<string, unknown>, archived = false) => ({ archived, status: 'active', resolved: { skill: { meta: { inputs } } } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.start.mockResolvedValue({ callId: '11111111-1111-4111-8111-111111111111' })
  m.state.mockResolvedValue({ default_skill_id: null })
  m.getAgent.mockResolvedValue(agent({}))
})

describe('POST /api/admin/ecom/outreach/test-call', () => {
  it('refuses a store admin: no outreach scope, or not the platform administrator', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await post(lead)).status).toBe(403)
    // a store admin holding the scope by some grant is still not the platform admin
    vi.mocked(requireAdminScope).mockResolvedValueOnce({ adminId: 's1', role: 'store_admin', scopes: ['ecom_outreach:write'] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post(lead)).status).toBe(403)
    expect(m.start).not.toHaveBeenCalled()
  })

  it('401 without a session', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post(lead)).status).toBe(401)
  })

  it('requires every lead field a list row gives, and a valid phone and language', async () => {
    expect((await post({})).status).toBe(400)
    for (const k of ['businessName', 'source', 'category', 'city', 'ownerName', 'language']) {
      const { [k]: _gone, ...rest } = lead as Record<string, string>
      const r = await post(rest)
      expect(r.status, k).toBe(400)
      expect((await r.json()).error).toContain(k)
    }
    expect((await post({ ...lead, phone: '12345' })).status).toBe(400)
    expect((await post({ ...lead, language: 'fr' })).status).toBe(400)
    expect(m.start).not.toHaveBeenCalled()
  })

  it('starts the test call with the normalized number, under ecom_outreach:write, with no agent when none is set', async () => {
    const r = await post({ ...lead, phone: '098765 43210' })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ callId: '11111111-1111-4111-8111-111111111111' })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(m.start).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+919876543210', language: 'ta', program: 'showcase-offer', businessName: 'Acme Sweets', source: 'maps', category: 'Sweets', city: 'Pune', ownerName: 'Asha', skillId: null, inputs: {} }),
      'admin:a1'
    )
    expect(m.getAgent).not.toHaveBeenCalled()
  })

  it('takes the program default agent when none is given, and the chosen one otherwise', async () => {
    m.state.mockResolvedValueOnce({ default_skill_id: SKILL })
    await post(lead)
    expect(m.getAgent).toHaveBeenCalledWith(SKILL)
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ skillId: SKILL }), 'admin:a1')
    m.getAgent.mockClear()
    const OTHER = '22222222-2222-4222-8222-222222222222'
    await post({ ...lead, skillId: OTHER })
    expect(m.getAgent).toHaveBeenCalledWith(OTHER)
  })

  it('404 for an unknown agent, 400 for an archived one', async () => {
    m.getAgent.mockResolvedValueOnce(null)
    expect((await post({ ...lead, skillId: SKILL })).status).toBe(404)
    m.getAgent.mockResolvedValueOnce(agent({}, true))
    expect((await post({ ...lead, skillId: SKILL })).status).toBe(400)
    expect(m.start).not.toHaveBeenCalled()
  })

  it("requires the agent's own required inputs, and fills its role inputs from the lead fields", async () => {
    m.getAgent.mockResolvedValue(agent({ phone: spec('phone', true, 'contact'), who: spec('text', true, 'name'), shop: spec('text', true), note: spec('text', false) }))
    const missing = await post({ ...lead, skillId: SKILL })
    expect(missing.status).toBe(400)
    expect((await missing.json()).error).toBe('shop is required')
    expect(m.start).not.toHaveBeenCalled()
    const ok = await post({ ...lead, skillId: SKILL, inputs: { shop: 'Blue Door' } })
    expect(ok.status).toBe(200)
    expect(m.start).toHaveBeenCalledWith(expect.objectContaining({ skillId: SKILL, inputs: { phone: '+919876543210', who: 'Asha', shop: 'Blue Door' } }), 'admin:a1')
  })

  it('maps lib refusals to their status', async () => {
    m.start.mockRejectedValueOnce(new TestCallError("Only the program's test numbers can get a test call", 403))
    const r = await post(lead)
    expect(r.status).toBe(403)
    expect((await r.json()).error).toContain('test numbers')
    m.start.mockRejectedValueOnce(new TestCallError('twilio refused', 502, 'c1'))
    const r2 = await post(lead)
    expect(r2.status).toBe(502)
    expect(await r2.json()).toEqual({ error: 'twilio refused', callId: 'c1' })
    m.start.mockRejectedValueOnce(new Error('db down'))
    expect((await post(lead)).status).toBe(500)
  })
})
