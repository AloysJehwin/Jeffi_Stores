import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), detail: vi.fn(), change: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/enquiries/detail', () => ({ enquiryDetail: m.detail }))
vi.mock('@/lib/enquiries/change', () => ({ changeEnquiry: m.change, deleteEnquiry: m.remove }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: async (key: string) => key }))

import { DELETE, GET, PATCH } from '@admin/app/api/(admin)/admin/enquiries/[id]/route'

const ID = '6f1d2c3b-0000-4000-8000-000000000001'
const OTHER = '6f1d2c3b-0000-4000-8000-000000000002'
const admin = { adminId: 'a1', role: 'moderator', scopes: ['enquiries:write'] }
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (method = 'GET', body?: unknown) => new NextRequest('https://admin.jeffistores.in/api/admin/enquiries/x', { method, body: body === undefined ? undefined : JSON.stringify(body) })
const patch = (body: unknown, id = ID) => PATCH(req('PATCH', body), ctx(id))

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue(admin)
  m.planGate.mockResolvedValue({ allowed: true })
  m.detail.mockResolvedValue({ id: ID })
  m.change.mockResolvedValue('done')
  m.remove.mockResolvedValue('indiamart')
})

describe('/api/admin/enquiries/[id]', () => {
  it('reads with the reading scope and changes with the writing one', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await GET(req(), ctx())).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:read')
    expect((await patch({ status: 'lost' })).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:write')
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'enquiries:write')
    m.requireAdminScope.mockResolvedValue(admin)
    m.planGate.mockResolvedValue({ allowed: false, upgradeRequired: 'growth' })
    expect((await patch({ status: 'lost' })).status).toBe(403)
    expect(m.detail).not.toHaveBeenCalled()
    expect(m.change).not.toHaveBeenCalled()
    expect(m.remove).not.toHaveBeenCalled()
  })

  it('shows the enquiry as the caller may see it, and 404 for one that is none', async () => {
    expect(await (await GET(req(), ctx())).json()).toEqual({ enquiry: { id: ID } })
    expect(m.detail).toHaveBeenCalledWith(ID, admin)
    m.detail.mockResolvedValue(null)
    expect((await GET(req(), ctx())).status).toBe(404)
    m.detail.mockClear()
    expect((await GET(req(), ctx('not-an-id'))).status).toBe(404)
    expect(m.detail).not.toHaveBeenCalled()
  })

  it('changes only what was sent and answers the enquiry as it is now', async () => {
    const res = await patch({ status: 'in_work', assignedTo: null, product: { productId: OTHER } })
    expect(await res.json()).toEqual({ enquiry: { id: ID } })
    expect(m.change).toHaveBeenCalledWith(ID, { status: 'in_work', assignedTo: null, product: { productId: OTHER, variantId: null } }, 'a1')
  })

  it('says what is wrong', async () => {
    for (const [body, status] of [
      [{}, 400],
      [{ status: 'sold' }, 400],
      [{ assignedTo: 'somebody' }, 400],
      [{ note: 'x'.repeat(5001) }, 400],
    ] as const) {
      expect((await patch(body)).status).toBe(status)
    }
    expect(m.change).not.toHaveBeenCalled()
    for (const [outcome, status, error] of [
      ['missing', 404, 'notFound'],
      ['person', 400, 'enquiryPerson'],
      ['product', 400, 'productNotFound'],
      ['customer', 400, 'customerNotFound'],
    ] as const) {
      m.change.mockResolvedValue(outcome)
      const res = await patch({ status: 'lost' })
      expect(res.status).toBe(status)
      expect(await res.json()).toEqual({ error })
    }
    expect((await patch({ status: 'lost' }, 'not-an-id')).status).toBe(404)
  })

  it('deletes', async () => {
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(200)
    expect(m.remove).toHaveBeenCalledWith(ID)
    m.remove.mockResolvedValue(null)
    expect((await DELETE(req('DELETE'), ctx())).status).toBe(404)
  })
})
