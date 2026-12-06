import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), facets: vi.fn(), templates: [{ key: 'cod-confirm', name: 'COD', description: 'd', trigger: 'trigger.event' }] }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ listWorkflows: m.list, createWorkflow: m.create, listFacets: m.facets, setWorkflowMeta: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/templates', () => ({ listWorkflowTemplates: () => m.templates }))
vi.mock('@controller/lib/outreach/workflows/template-setup', () => ({ createFromTemplate: vi.fn(), libraryAgentSlugs: () => ['showcase-offer'], TemplateUnresolved: class extends Error {} }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/route'
import { GET as TEMPLATES } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/templates/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = (body?: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
const get = () => GET(new NextRequest('http://localhost/x'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue([{ id: 'w1', name: 'One' }])
  m.create.mockResolvedValue({ id: 'w2', name: 'Two' })
  m.facets.mockResolvedValue({ tags: [], folders: [] })
})

describe('GET/POST /api/admin/ecom/outreach/workflows', () => {
  it('reads under :read and mutates under :write, platform admin only', async () => {
    await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await post({ name: 'x' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await get()).status).toBe(403)
    expect((await post({ name: 'x' })).status).toBe(403)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
  })

  it('lists the workflows', async () => {
    expect(await (await get()).json()).toEqual({ workflows: [{ id: 'w1', name: 'One' }], facets: { tags: [], folders: [] } })
    expect(m.list).toHaveBeenLastCalledWith({ archived: false, tags: [], q: undefined })
  })

  it('validates the body and creates with the admin as actor', async () => {
    expect((await post()).status).toBe(400)
    expect((await post({})).status).toBe(400)
    const r = await post({ name: 'Two', templateKey: 'cod-confirm' })
    expect(r.status).toBe(201)
    expect(await r.json()).toEqual({ workflow: { id: 'w2', name: 'Two' } })
    expect(m.create).toHaveBeenCalledWith({ name: 'Two', templateKey: 'cod-confirm' }, { id: 'a1', label: 'admin:a1' })
  })

  it('ignores an audience in the body: any value is accepted and never reaches the store', async () => {
    for (const audience of ['shopper', 'owner', 'nobody']) {
      m.create.mockClear()
      expect((await post({ name: 'Two', audience })).status).toBe(201)
      expect(m.create).toHaveBeenCalledWith({ name: 'Two' }, { id: 'a1', label: 'admin:a1' })
    }
  })

  it('maps an engine error with a status, and 500s otherwise', async () => {
    m.create.mockRejectedValueOnce(Object.assign(new Error('Unknown template'), { status: 400 }))
    const r = await post({ name: 'x', templateKey: 'nope' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toBe('Unknown template')
    m.list.mockRejectedValueOnce(new Error('db'))
    expect((await get()).status).toBe(500)
  })

  it('serves the builtin templates', async () => {
    const r = await TEMPLATES(new NextRequest('http://localhost/x'))
    expect((await r.json()).templates).toEqual(m.templates)
  })
})
