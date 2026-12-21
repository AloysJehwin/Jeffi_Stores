import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/catalog/brand', () => ({ storeDescriptorForPrompt: vi.fn() }))
vi.mock('@/lib/templates/variables', () => ({ listTemplateVariables: vi.fn() }))
vi.mock('@/lib/ai/enrich-field', () => ({ enrichField: vi.fn(), parseEnrichBody: (b: object) => b }))
vi.mock('@/lib/ai/enrichment-gate', () => ({ enrichmentStatus: vi.fn(async () => Response.json({ enabled: true })) }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/templates/ai/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { storeDescriptorForPrompt } from '@/lib/catalog/brand'
import { listTemplateVariables } from '@/lib/templates/variables'
import { enrichField } from '@/lib/ai/enrich-field'

const req = (body: unknown) => new NextRequest('http://localhost/api/admin/ecom/templates/ai', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
const body = { fieldLabel: 'Subject', value: 'Your order shipped', scope: 'mailer:write', format: 'subject' }

describe('POST /api/admin/ecom/templates/ai', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    vi.mocked(storeDescriptorForPrompt).mockResolvedValue('Jeffi, an online store')
    vi.mocked(listTemplateVariables).mockResolvedValue([{ key: 'order_number' }] as any)
    vi.mocked(enrichField).mockResolvedValue('Your order has shipped')
  })

  it('relays a scope rejection (templates:write) and refuses non-platform admins', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req(body))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'templates:write')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a2', role: 'super_admin', scopes: ['templates:write'] } as any)
    const res = await POST(req(body))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    expect(enrichField).not.toHaveBeenCalled()
  })

  it('400s on bad JSON and an unknown AI scope', async () => {
    expect((await POST(req('not json'))).status).toBe(400)
    const res = await POST(req({ ...body, scope: 'everything:write' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid AI scope' })
  })

  it('enriches the field for the platform brand through the AI gateway helper', async () => {
    const res = await POST(req(body))
    expect(await res.json()).toEqual({ result: 'Your order has shipped' })
    expect(enrichField).toHaveBeenCalledWith(expect.objectContaining({ store: 'Jeffi, an online store', builtins: [{ key: 'order_number' }], fieldLabel: 'Subject', value: 'Your order shipped', format: 'subject' }))
  })

  it('still enriches when the variable list cannot be loaded', async () => {
    vi.mocked(listTemplateVariables).mockRejectedValue(new Error('db'))
    expect((await POST(req(body))).status).toBe(200)
    expect(vi.mocked(enrichField).mock.calls[0][0].builtins).toBeUndefined()
  })

  it('returns the AI error with its status, else 503', async () => {
    vi.mocked(enrichField).mockRejectedValueOnce(Object.assign(new Error('Value too short'), { status: 400 }))
    const short = await POST(req(body))
    expect([short.status, await short.json()]).toEqual([400, { error: 'Value too short' }])
    vi.mocked(enrichField).mockRejectedValueOnce(new Error('gateway down'))
    expect((await POST(req(body))).status).toBe(503)
  })
})

describe('GET /api/admin/ecom/templates/ai', () => {
  it('reports the switch to a templates reader, else relays the refusal', async () => {
    const get = () => GET(new NextRequest('http://localhost/api/admin/ecom/templates/ai'))
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
    expect(await (await get()).json()).toEqual({ enabled: true })
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'templates:read')
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
  })
})
