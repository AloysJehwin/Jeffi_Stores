import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// WP4.3: list filters, the labels PATCH and the template setup route.

const m = vi.hoisted(() => {
  class TemplateUnresolved extends Error {
    status = 422
    constructor(public unresolved: unknown[]) {
      super('Not set up yet: x')
    }
  }
  return { list: vi.fn(), facets: vi.fn(), meta: vi.fn(), from: vi.fn(), TemplateUnresolved }
})
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ listWorkflows: m.list, createWorkflow: vi.fn(), listFacets: m.facets, setWorkflowMeta: m.meta }))
vi.mock('@controller/lib/outreach/workflows/templates', () => ({ listWorkflowTemplates: () => [{ key: 'hot-lead-routing', category: 'Sales', requirements: [{ kind: 'agent', name: 'lead-qualifier' }] }] }))
vi.mock('@controller/lib/outreach/workflows/template-setup', () => ({ createFromTemplate: m.from, libraryAgentSlugs: () => ['showcase-offer'], TemplateUnresolved: m.TemplateUnresolved }))

import { GET, PATCH } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/route'
import { GET as TEMPLATES, POST as SETUP } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/templates/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const body = (method: string, b?: unknown) => ({ method, ...(b === undefined ? {} : { body: JSON.stringify(b) }) })
const get = (qs = '') => GET(new NextRequest(`http://localhost/x${qs}`))
const patch = (b?: unknown) => PATCH(new NextRequest('http://localhost/x', body('PATCH', b)))
const setup = (b?: unknown) => SETUP(new NextRequest('http://localhost/x', body('POST', b)))
const actor = { id: 'a1', label: 'admin:a1' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue([])
  m.facets.mockResolvedValue({ tags: ['sales'], folders: ['Q1'] })
})

describe('GET /workflows filters', () => {
  it('passes the tags, folder, search and archive switch to the store, and returns the facets for the same view', async () => {
    const r = await get('?tag=sales&tag=whatsapp&folder=Q1&q=intro&archived=1')
    expect(m.list).toHaveBeenLastCalledWith({ archived: true, tags: ['sales', 'whatsapp'], folder: 'Q1', q: 'intro' })
    expect(m.facets).toHaveBeenLastCalledWith({ archived: true })
    expect(await r.json()).toEqual({ workflows: [], facets: { tags: ['sales'], folders: ['Q1'] } })
  })

  it('an empty folder parameter means workflows with no folder', async () => {
    await get('?folder=')
    expect(m.list).toHaveBeenLastCalledWith(expect.objectContaining({ folder: '' }))
    await get()
    expect(m.list.mock.calls.at(-1)![0]).not.toHaveProperty('folder')
  })
})

describe('PATCH /workflows (tags and folder)', () => {
  beforeEach(() => m.meta.mockResolvedValue({ id: ID, tags: ['a'], folder: null }))

  it('gates on the write scope, platform admin only', async () => {
    await patch({ id: ID, tags: ['a'] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await patch({ id: ID, tags: ['a'] })).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await patch({ id: ID, tags: ['a'] })).status).toBe(403)
  })

  it('validates the body', async () => {
    expect((await patch()).status).toBe(400)
    expect((await patch({ id: 'nope', tags: [] })).status).toBe(400)
    expect((await patch({ id: ID })).status).toBe(400)
    expect((await patch({ id: ID, tags: Array.from({ length: 41 }, () => 'a') })).status).toBe(400)
    expect(m.meta).not.toHaveBeenCalled()
  })

  it('writes the labels with the admin as actor and maps store errors', async () => {
    const r = await patch({ id: ID, tags: ['a'], folder: null })
    expect(await r.json()).toEqual({ workflow: { id: ID, tags: ['a'], folder: null } })
    expect(m.meta).toHaveBeenCalledWith(ID, { tags: ['a'], folder: null }, actor)
    m.meta.mockRejectedValueOnce(Object.assign(new Error('Workflow not found'), { status: 404 }))
    expect((await patch({ id: ID, folder: 'Q1' })).status).toBe(404)
  })
})

describe('/workflows/templates', () => {
  it('lists the templates with category and requirements, and the agents the library can create', async () => {
    const r = await TEMPLATES(new NextRequest('http://localhost/x'))
    expect(await r.json()).toEqual({ templates: [{ key: 'hot-lead-routing', category: 'Sales', requirements: [{ kind: 'agent', name: 'lead-qualifier' }] }], libraryAgents: ['showcase-offer'] })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
  })

  it('POST gates on the write scope and validates the body', async () => {
    expect((await setup()).status).toBe(400)
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    expect((await setup({})).status).toBe(400)
    expect((await setup({ key: 'x', choices: { 'agent:a': { use: 'x'.repeat(200) } } })).status).toBe(400)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await setup({ key: 'x' })).status).toBe(401)
    expect(m.from).not.toHaveBeenCalled()
  })

  it('creates the draft from the setup and answers 201', async () => {
    m.from.mockResolvedValue({ workflow: { id: 'd1' }, validation: { ok: true, errors: [], warnings: [] }, unconfigured: [] })
    const input = { key: 'hot-lead-routing', name: 'Mine', choices: { 'agent:lead-qualifier': { use: 'a1' }, 'agent:x': { create: true }, 'secret:Y': { leave: true } } }
    const r = await setup(input)
    expect(r.status).toBe(201)
    expect((await r.json()).workflow).toEqual({ id: 'd1' })
    expect(m.from).toHaveBeenCalledWith(input, actor)
  })

  it('answers 422 with what is still open, and maps other errors', async () => {
    m.from.mockRejectedValueOnce(new m.TemplateUnresolved([{ kind: 'agent', name: 'lead-qualifier' }]))
    const r = await setup({ key: 'hot-lead-routing' })
    expect(r.status).toBe(422)
    expect(await r.json()).toEqual({ error: 'Not set up yet: x', unresolved: [{ kind: 'agent', name: 'lead-qualifier' }] })
    m.from.mockRejectedValueOnce(Object.assign(new Error('Unknown template'), { status: 404 }))
    expect((await setup({ key: 'nope' })).status).toBe(404)
    m.from.mockRejectedValueOnce(new Error('db'))
    expect((await setup({ key: 'x' })).status).toBe(500)
  })
})
