import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/take-over', () => ({ takeOverPreview: m.preview, takeOverApply: m.apply }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/[id]/take-over/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const ID = '11111111-1111-4111-8111-111111111111'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const get = (id = ID) => GET(new NextRequest('http://localhost/x'), ctx(id))
const post = (body: unknown = {}, id = ID) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), ctx(id))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.preview.mockResolvedValue({ template: { key: 'showcase-call', name: 'Showcase reach on call' }, summary: { same: false }, rev: 4 })
  m.apply.mockResolvedValue({ workflow: { id: ID }, validation: { ok: true, errors: [], warnings: [] }, summary: { same: false } })
})

describe('GET /workflows/[id]/take-over', () => {
  it('gates on the read scope and says what the template\'s new version would change', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    const res = await get()
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    expect(await res.json()).toMatchObject({ template: { key: 'showcase-call' }, rev: 4 })
    expect(m.preview).toHaveBeenCalledWith(ID)
    expect((await get('nope')).status).toBe(400)
  })
})

describe('POST /workflows/[id]/take-over', () => {
  it('gates on the write scope and makes the draft with the revision it was shown', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post()).status).toBe(401)
    const res = await post({ rev: 4 })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    expect(res.status).toBe(200)
    expect(m.apply).toHaveBeenCalledWith(ID, { id: 'a1', label: 'admin:a1' }, { rev: 4 })
    await post({ rev: 'x' })
    expect(m.apply).toHaveBeenLastCalledWith(ID, expect.anything(), { rev: undefined })
  })

  it('400 on a bad id, the engine status when it throws', async () => {
    expect((await post({}, 'nope')).status).toBe(400)
    m.apply.mockRejectedValueOnce(Object.assign(new Error('The draft already matches the template'), { status: 409 }))
    expect((await post()).status).toBe(409)
  })
})
