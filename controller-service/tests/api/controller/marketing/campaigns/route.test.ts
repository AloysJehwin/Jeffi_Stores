import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ ImportError: class ImportError extends Error { constructor(m: string, public status = 400) { super(m) } } }))
vi.mock('@controller/lib/ecom-campaigns/segments', () => ({ RuleError: class RuleError extends Error {} }))
vi.mock('@controller/lib/ecom-campaigns/campaigns', () => ({
  CampaignError: class CampaignError extends Error { constructor(m: string, public status = 400) { super(m) } },
  listCampaigns: vi.fn(), createCampaign: vi.fn(), cleanCampaign: vi.fn((b: unknown) => b),
}))
vi.mock('@controller/lib/ecom-campaigns/templates', () => ({ listTemplates: vi.fn() }))
vi.mock('@controller/lib/ecom-campaigns/ai', () => ({ aiEmailCopy: vi.fn(), aiSubjects: vi.fn(), aiSequence: vi.fn(), aiTemplateVars: vi.fn(), aiAudience: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/campaigns/route'
import { GET as TEMPLATES } from '@controller/app/api/(controller)/controller/marketing/campaigns/templates/route'
import { POST as AI } from '@controller/app/api/(controller)/controller/marketing/campaigns/ai/route'
import { requireController } from '@/lib/controller-auth/gate'
import { CampaignError, createCampaign, listCampaigns } from '@controller/lib/ecom-campaigns/campaigns'
import { listTemplates } from '@controller/lib/ecom-campaigns/templates'
import { aiEmailCopy, aiSubjects } from '@controller/lib/ecom-campaigns/ai'

const req = (path: string, method = 'GET', body?: unknown) =>
  new NextRequest(`http://localhost/api/controller/marketing/campaigns${path}`, { method, ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) })
const deny = () => vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'x' }, { status: 403 }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('campaigns list / create', () => {
  it('GET is gated on marketing:read', async () => {
    deny()
    expect((await GET(req(''))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listCampaigns).not.toHaveBeenCalled()
  })

  it('GET lists campaigns', async () => {
    vi.mocked(listCampaigns).mockResolvedValue({ campaigns: [{ id: 'c1' }], brought: null } as any)
    expect(await (await GET(req(''))).json()).toEqual({ campaigns: [{ id: 'c1' }], brought: null })
  })

  it('POST is gated on marketing:write', async () => {
    deny()
    expect((await POST(req('', 'POST', { name: 'n' }))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(createCampaign).not.toHaveBeenCalled()
  })

  it('POST creates a draft with the actor id', async () => {
    vi.mocked(createCampaign).mockResolvedValue({ id: 'c1' } as any)
    const res = await POST(req('', 'POST', { name: 'n' }))
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ campaign: { id: 'c1' } })
    expect(createCampaign).toHaveBeenCalledWith({ name: 'n' }, 'a1')
  })

  it('POST maps a CampaignError to its status', async () => {
    vi.mocked(createCampaign).mockRejectedValue(new CampaignError('Name it', 422))
    const res = await POST(req('', 'POST', {}))
    expect(res.status).toBe(422)
    expect(await res.json()).toEqual({ error: 'Name it' })
  })

  it('GET 500s on an unexpected failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listCampaigns).mockRejectedValue(new Error('db'))
    expect((await GET(req(''))).status).toBe(500)
  })
})

describe('campaigns/templates', () => {
  it('is gated on marketing:read', async () => {
    deny()
    expect((await TEMPLATES(req('/templates?channel=sms'))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:read')
    expect(listTemplates).not.toHaveBeenCalled()
  })

  it('400s on an unknown channel', async () => {
    expect((await TEMPLATES(req('/templates?channel=fax'))).status).toBe(400)
  })

  it('lists templates for a channel', async () => {
    vi.mocked(listTemplates).mockResolvedValue([{ slug: 's' }] as any)
    expect(await (await TEMPLATES(req('/templates?channel=whatsapp'))).json()).toEqual({ templates: [{ slug: 's' }] })
    expect(listTemplates).toHaveBeenCalledWith('whatsapp')
  })
})

describe('campaigns/ai', () => {
  it('is gated on marketing:write', async () => {
    deny()
    expect((await AI(req('/ai', 'POST', { task: 'copy' }))).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(aiEmailCopy).not.toHaveBeenCalled()
  })

  it('400s on an unknown task', async () => {
    expect((await AI(req('/ai', 'POST', { task: 'nope' }))).status).toBe(400)
  })

  it('returns the helper result', async () => {
    vi.mocked(aiSubjects).mockResolvedValue({ ok: true, value: ['a', 'b'] } as any)
    const res = await AI(req('/ai', 'POST', { task: 'subjects', goal: 'g' }))
    expect(await res.json()).toEqual({ result: ['a', 'b'] })
  })

  it('502s when the helper reports an error', async () => {
    vi.mocked(aiEmailCopy).mockResolvedValue({ ok: false, error: 'gateway down' } as any)
    const res = await AI(req('/ai', 'POST', { task: 'copy' }))
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'gateway down' })
  })
})
