import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ agentListSpec: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({
  ImportError: class ImportError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  },
}))
vi.mock('@controller/lib/outreach/list-schema', () => ({ agentListSpec: m.agentListSpec, STATUS_COLUMNS: ['jeffi_id', 'jeffi_status'] }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/outreach/lists/spec/route'
import { ImportError } from '@controller/lib/outreach/import'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const base = 'http://localhost/api/admin/ecom/outreach/lists/spec'
const AGENT = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.agentListSpec.mockResolvedValue({ skillId: null, title: 'Showcase', mode: 'contacts', fields: [{ name: 'phone' }], phoneField: 'phone', inputs: [{ secret: 1 }] })
})

describe('GET /api/admin/ecom/outreach/lists/spec', () => {
  it('401 / 403 gates', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(base))).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(new NextRequest(base))).status).toBe(403)
    expect(m.agentListSpec).not.toHaveBeenCalled()
  })

  it('defaults to the built-in Showcase and strips the inputs', async () => {
    const res = await GET(new NextRequest(base))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.spec).toEqual({ skillId: null, title: 'Showcase', mode: 'contacts', fields: [{ name: 'phone' }], phoneField: 'phone' })
    expect(body.statusColumns).toEqual(['jeffi_id', 'jeffi_status'])
    expect(m.agentListSpec).toHaveBeenCalledWith(null)
    await GET(new NextRequest(`${base}?agent=default`))
    expect(m.agentListSpec).toHaveBeenLastCalledWith(null)
  })

  it('looks up a custom agent by id', async () => {
    await GET(new NextRequest(`${base}?agent=${AGENT}`))
    expect(m.agentListSpec).toHaveBeenCalledWith(AGENT)
  })

  it('400s an invalid agent id', async () => {
    const res = await GET(new NextRequest(`${base}?agent=nope`))
    expect(res.status).toBe(400)
    expect(m.agentListSpec).not.toHaveBeenCalled()
  })

  it('maps an ImportError to its status and 500s anything else', async () => {
    m.agentListSpec.mockRejectedValueOnce(new ImportError('Agent not found', 404))
    expect((await GET(new NextRequest(`${base}?agent=${AGENT}`))).status).toBe(404)
    m.agentListSpec.mockRejectedValueOnce(new Error('boom'))
    expect((await GET(new NextRequest(base))).status).toBe(500)
  })
})
