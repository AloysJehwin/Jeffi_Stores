import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/ai/template-scenario.schema', async () => {
  const { z } = await import('zod')
  return { TemplateScenarioRequest: z.object({ scenarioText: z.string().min(3), isPlatformLibrary: z.boolean().default(false) }) }
})
vi.mock('@/lib/ai/template-scenario', () => {
  class TemplateScenarioError extends Error { status = 422 }
  return { fillFromScenario: vi.fn(), rateLimit: vi.fn(), TemplateScenarioError }
})
vi.mock('@/lib/ai/billing', () => {
  class AiWalletError extends Error { status = 402; balanceInr = 1; neededInr = 5 }
  return { AiWalletError }
})
vi.mock('@/lib/ai/media', () => {
  class AiMediaError extends Error { status = 415 }
  return { AiMediaError }
})

import { POST } from '@controller/app/api/(admin)/admin/ecom/templates/scenario/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { fillFromScenario, rateLimit, TemplateScenarioError } from '@/lib/ai/template-scenario'
import { AiWalletError } from '@/lib/ai/billing'
import { AiMediaError } from '@/lib/ai/media'

const req = (body: unknown) => new NextRequest('http://localhost/api/admin/ecom/templates/scenario', { method: 'POST', body: JSON.stringify(body) })
const body = { scenarioText: 'order shipped', isPlatformLibrary: false }

describe('POST /api/admin/ecom/templates/scenario', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [], email: 'a@x.in' } as any)
    vi.mocked(rateLimit).mockReturnValue(true as any)
    vi.mocked(fillFromScenario).mockResolvedValue({ body: 'Hi' } as any)
  })

  it('relays a scope rejection (templates:write) and refuses non-platform admins', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req(body))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'templates:write')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    expect((await POST(req(body))).status).toBe(403)
    expect(fillFromScenario).not.toHaveBeenCalled()
  })

  it('400s on a bad body and 429s when rate limited', async () => {
    expect((await POST(req({ scenarioText: 'x' }))).status).toBe(400)
    vi.mocked(rateLimit).mockReturnValue(false as any)
    expect((await POST(req(body))).status).toBe(429)
    expect(fillFromScenario).not.toHaveBeenCalled()
  })

  it('fills as the platform library: no tenant, library pricing forced, actor recorded', async () => {
    const res = await POST(req(body))
    expect(await res.json()).toEqual({ body: 'Hi' })
    expect(fillFromScenario).toHaveBeenCalledWith(expect.objectContaining({ scenarioText: 'order shipped' }), null, true, 'a@x.in')
    expect(rateLimit).toHaveBeenCalledWith('a1', 'order shipped')
  })

  it('maps wallet, media and scenario errors to their statuses, anything else to 502', async () => {
    vi.mocked(fillFromScenario).mockRejectedValueOnce(new (AiWalletError as any)('low'))
    const wallet = await POST(req(body))
    expect([wallet.status, await wallet.json()]).toEqual([402, { error: 'low', balanceInr: 1, neededInr: 5 }])
    vi.mocked(fillFromScenario).mockRejectedValueOnce(new (AiMediaError as any)('bad image'))
    expect((await POST(req(body))).status).toBe(415)
    vi.mocked(fillFromScenario).mockRejectedValueOnce(new (TemplateScenarioError as any)('unparseable'))
    expect((await POST(req(body))).status).toBe(422)
    vi.mocked(fillFromScenario).mockRejectedValueOnce(new Error('boom'))
    expect((await POST(req(body))).status).toBe(502)
    vi.mocked(fillFromScenario).mockRejectedValueOnce('weird')
    const odd = await POST(req(body))
    expect([odd.status, await odd.json()]).toEqual([502, { error: 'AI service error' }])
  })
})
