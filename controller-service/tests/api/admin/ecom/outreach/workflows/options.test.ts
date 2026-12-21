import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ skills: vi.fn(), lists: vi.fn(), fetch: vi.fn(), workflows: vi.fn(), callable: vi.fn(), connections: vi.fn(), query: vi.fn(), active: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ listSkills: m.skills }))
vi.mock('@controller/lib/outreach/lists', () => ({ listLists: m.lists }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ listWorkflows: m.workflows }))
vi.mock('@controller/lib/outreach/workflows/nodes/callable', () => ({ callableInputsByWorkflow: m.callable }))
vi.mock('@controller/lib/outreach/workflows/connections', () => ({ listConnections: m.connections }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ SHOWCASE_PROGRAM: 'showcase-offer', contactProgram: (a: string) => (a === 'shopper' ? 'store' : 'showcase-offer') }))
vi.mock('@/lib/messaging/library', () => ({ messagingTenant: async () => ({ tenantId: 't', slug: 'platform' }), serviceToken: () => 'tok' }))
vi.mock('@/lib/shared/ai-client', () => ({ aiActiveProviders: m.active }))
vi.mock('@/lib/messaging/wa-provider', () => ({
  activeWhatsAppProvider: async () => 'aws',
  approvedOnProvider: (t: any) => t?.aws_approval_status === 'approved',
}))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/options/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'
import { WORKFLOW_TOOL_EXCLUDE } from '@controller/lib/outreach/workflows/node-manifest'

const get = () => GET(new NextRequest('http://localhost/x'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.skills.mockResolvedValue([
    { id: 's1', slug: 'offer', title: 'Offer', description: 'Sells the offer', status: 'active', audience: 'lead', archived_at: null },
    { id: 's2', slug: 'old', title: 'Old', description: null, status: 'paused', audience: 'shopper', archived_at: '2026-01-01' },
  ])
  m.workflows.mockResolvedValue([{ id: 'w1', name: 'Follow-up', status: 'active', audience: 'lead', published: true, slug: 'follow-up', runs: {} }])
  m.callable.mockResolvedValue(new Map())
  m.connections.mockResolvedValue([])
  m.lists.mockImplementation(async (p: string) => [{ id: `l-${p}`, name: p, program: p }])
  m.fetch.mockImplementation(async (url: string) => ({
    ok: true,
    json: async () =>
      url.includes('channel=whatsapp')
        ? { items: [{ slug: 'a', name: 'A', aws_approval_status: 'approved' }, { slug: 'b', name: 'B', aws_approval_status: 'pending' }] }
        : { items: [{ slug: 's1', name: 'Sms one' }, { slug: 's2', name: 'Gone', status: 'archived' }] },
  }))
  vi.stubGlobal('fetch', m.fetch)
})

describe('GET /api/admin/ecom/outreach/workflows/options', () => {
  it('gates on read for the platform admin', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await get()).status).toBe(403)
  })

  it('assembles agents, lists, approved templates, SMS templates and usable tools', async () => {
    const body = await (await get()).json()
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(body.agents).toEqual([{ id: 's1', slug: 'offer', title: 'Offer', description: 'Sells the offer', status: 'active', audience: 'lead' }])
    expect(body.workflows).toEqual([{ id: 'w1', name: 'Follow-up', status: 'active', published: true }])
    expect(body.lists.map((l: any) => l.id)).toEqual(['l-showcase-offer', 'l-store'])
    expect(body.whatsappTemplates).toEqual([{ slug: 'a', name: 'A', approved: true }, { slug: 'b', name: 'B', approved: false }])
    expect(body.smsTemplates).toEqual([{ slug: 's1', name: 'Sms one' }])
    const names = body.tools.map((t: any) => t.name)
    for (const x of WORKFLOW_TOOL_EXCLUDE) expect(names).not.toContain(x)
    expect(names).not.toContain('endCall')
    expect(names).not.toContain('switchLanguage')
    expect(names).toContain('getOrder')
  })

  it('reads the templates from the DB when messaging-service does not answer, approved ones first', async () => {
    m.fetch.mockRejectedValue(new Error('ECONNREFUSED'))
    m.query.mockImplementation(async (_sql: string, [channel]: string[]) => ({
      rows: channel === 'whatsapp'
        ? [{ slug: 'z', name: 'Zed', status: 'active', aws_approval_status: 'approved' }, { slug: 'y', name: 'Old', status: 'archived' }, { slug: 'b', name: 'Bee', status: 'active' }]
        : [{ slug: 's1', name: 'Sms one', status: 'active' }],
    }))
    const body = await (await get()).json()
    expect(body.whatsappTemplates).toEqual([{ slug: 'z', name: 'Zed', approved: true }, { slug: 'b', name: 'Bee', approved: false }])
    expect(body.smsTemplates).toEqual([{ slug: 's1', name: 'Sms one' }])
  })

  it('offers only utility WhatsApp templates', async () => {
    m.fetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => ({
        items: url.includes('channel=whatsapp')
          ? [
              { slug: 'order/shipped', name: 'Shipped', meta_category: 'UTILITY', category: 'transactional' },
              { slug: 'recategorised', name: 'Moved', meta_category: 'MARKETING', category: 'transactional' },
              { slug: 'own/sale', name: 'Sale', category: 'marketing' },
              { slug: 'cart/abandoned', name: 'Cart', category: 'automation' },
              { slug: 'otp/verify', name: 'OTP', meta_category: 'AUTHENTICATION' },
            ]
          : [],
      }),
    }))
    const body = await (await get()).json()
    expect(body.whatsappTemplates.map((t: any) => t.slug)).toEqual(['order/shipped'])
  })

  it('does not filter the agents by audience: lead, shopper and owner agents all list, only archived ones go', async () => {
    m.skills.mockResolvedValue([
      { id: 's1', slug: 'a', title: 'A', description: null, status: 'active', audience: 'lead', archived_at: null },
      { id: 's2', slug: 'b', title: 'B', description: null, status: 'active', audience: 'shopper', archived_at: null },
      { id: 's3', slug: 'c', title: 'C', description: null, status: 'active', audience: 'owner', archived_at: null },
    ])
    const body = await (await get()).json()
    expect(body.agents.map((a: any) => a.slug)).toEqual(['a', 'b', 'c'])
    expect(m.skills).toHaveBeenCalledWith({ tenantId: null })
  })

  it('lists the lists of every program, and workflows without an audience', async () => {
    m.workflows.mockResolvedValue([
      { id: 'w1', name: 'One', status: 'active', audience: 'owner', published: true },
      { id: 'w2', name: 'Two', status: 'paused', audience: 'shopper', published: false },
    ])
    const body = await (await get()).json()
    expect(body.lists.map((l: any) => l.program).sort()).toEqual(['showcase-offer', 'store'])
    expect(body.workflows.map((w: any) => w.id)).toEqual(['w1', 'w2'])
    for (const w of body.workflows) expect(w).not.toHaveProperty('audience')
  })

  it('adds a callable workflow’s declared inputs to its entry', async () => {
    m.callable.mockResolvedValue(new Map([['w1', [{ name: 'phone', type: 'text', required: true }]]]))
    const body = await (await get()).json()
    expect(body.workflows[0].inputs).toEqual([{ name: 'phone', type: 'text', required: true }])
  })

  it('load=live_models lists the gateway’s live models as provider:model, defaults first, for the platform', async () => {
    m.active.mockResolvedValue({
      capabilities: {
        live: [
          { provider: 'google', label: 'Google', models: [{ id: 'gemini-4-live', label: 'Gemini 4 Live' }, { id: 'gemini-live-1', label: 'Gemini Live 1', default: true, priced: true }] },
          { provider: 'acme', label: 'Acme', models: [{ id: 'talk-1', label: 'Talk 1' }] },
        ],
      },
    })
    const r = await GET(new NextRequest('http://localhost/x?load=live_models&voiceEngine=gemini_live'))
    expect(r.status).toBe(200)
    expect(m.active).toHaveBeenCalledWith('live', { cacheNamespace: 'platform' })
    expect((await r.json()).options).toEqual([
      { value: 'google:gemini-live-1', label: 'Google · Gemini Live 1' },
      { value: 'google:gemini-4-live', label: 'Google · Gemini 4 Live' },
      { value: 'acme:talk-1', label: 'Acme · Talk 1' },
    ])
    expect(m.skills).not.toHaveBeenCalled()
  })

  it('load=live_models gives an empty list, not an error, when the gateway does not answer', async () => {
    m.active.mockRejectedValue(new Error('gateway down'))
    const r = await GET(new NextRequest('http://localhost/x?load=live_models'))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ options: [] })
    m.active.mockResolvedValue({ capabilities: {} })
    expect(await (await GET(new NextRequest('http://localhost/x?load=live_models'))).json()).toEqual({ options: [] })
  })

  it('load=live_models is gated like the rest', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest('http://localhost/x?load=live_models'))).status).toBe(401)
    expect(m.active).not.toHaveBeenCalled()
  })

  it('gives empty template pickers when neither the messaging service nor the DB answers', async () => {
    m.fetch.mockRejectedValue(new Error('down'))
    m.query.mockRejectedValue(new Error('no db'))
    const body = await (await get()).json()
    expect(body.whatsappTemplates).toEqual([])
    expect(body.smsTemplates).toEqual([])
    expect(body.agents).toHaveLength(1)
  })
})
