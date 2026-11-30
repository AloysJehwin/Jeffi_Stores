import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ agentListSpec: vi.fn(), templateCsv: vi.fn(), templateXlsx: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({
  ImportError: class ImportError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  },
}))
vi.mock('@controller/lib/outreach/list-schema', () => ({ agentListSpec: m.agentListSpec, templateCsv: m.templateCsv, templateXlsx: m.templateXlsx }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/template/route'
import { ImportError } from '@controller/lib/outreach/import'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const base = 'http://localhost/api/admin/ecom/outreach/lists/template'
const AGENT = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.agentListSpec.mockResolvedValue({ skillId: null, title: 'Showcase' })
  m.templateCsv.mockReturnValue('name,phone\nA,9876543210\n')
  m.templateXlsx.mockReturnValue(Buffer.from([80, 75, 3, 4]))
})

describe('GET /api/admin/ecom/outreach/lists/template', () => {
  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(base))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(new NextRequest(base))).status).toBe(403)
    expect(m.agentListSpec).not.toHaveBeenCalled()
  })

  it('400s an invalid agent id', async () => {
    expect((await GET(new NextRequest(`${base}?agent=nope`))).status).toBe(400)
    expect(m.agentListSpec).not.toHaveBeenCalled()
  })

  it('serves the CSV template for the built-in Showcase by default', async () => {
    const res = await GET(new NextRequest(base))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="showcase-template.csv"')
    expect(await res.text()).toBe('name,phone\nA,9876543210\n')
    expect(m.agentListSpec).toHaveBeenCalledWith(null)
  })

  it('serves the xlsx template named after the agent', async () => {
    m.agentListSpec.mockResolvedValue({ skillId: AGENT, title: 'Tailor Jobs & Co!' })
    const res = await GET(new NextRequest(`${base}?agent=${AGENT}&format=xlsx`))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('spreadsheetml.sheet')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="tailor-jobs-co-template.xlsx"')
    expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([80, 75, 3, 4]))
    expect(m.agentListSpec).toHaveBeenCalledWith(AGENT)
  })

  it('falls back to csv for an unknown format', async () => {
    const res = await GET(new NextRequest(`${base}?format=pdf`))
    expect(res.headers.get('Content-Type')).toContain('text/csv')
  })

  it('maps an ImportError to its status and 500s anything else', async () => {
    m.agentListSpec.mockRejectedValueOnce(new ImportError('Agent not found', 404))
    expect((await GET(new NextRequest(`${base}?agent=${AGENT}`))).status).toBe(404)
    m.agentListSpec.mockRejectedValueOnce(new Error('boom'))
    expect((await GET(new NextRequest(base))).status).toBe(500)
  })
})
